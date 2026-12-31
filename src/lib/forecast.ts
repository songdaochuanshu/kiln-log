import { finishEntry, legacyFan, type CalibrationPhase, type Entry, type Firing } from './firing'
import { FORECAST_HORIZONS } from './forecastVerification'
import { calibrationOffset } from './calibration'
import { woodTrajectory } from './woodTrajectory'
import { FORECAST_TARGETS } from './reminders'

// Forecast from the latest reading and the current charge of wood.
// Without a recorded stoke, use the measured trend with a decaying slope.

export interface ForecastPoint {
  minutes: number
  at: number
  value: number
  low: number
  high: number
}

export interface ForecastTarget {
  value: number
  reached: boolean
  /** Minutes from the anchor until the centre line reaches the target. */
  minutes: number | null
}

export type UnsettledReason = '刚添柴' | '刚调风机' | '刚动闸板' | '刚关窑门' | '窑门刚留缝'

export interface Forecast {
  status: 'finished' | 'ready' | 'need-temperature' | 'need-second-reading'
  anchorAt: number
  lastReadingAt?: number
  lastReadingValue?: number
  /** Estimated temperature at the anchor time. */
  current?: number
  /** Estimated temperature at the anchor without the learned offset. */
  baseCurrent?: number
  leadMinutes?: number
  phase?: CalibrationPhase
  woodAt?: number
  appliedCorrection?: number
  /** Centre-line ramp rate, °C per 10 minutes. */
  ratePer10?: number
  points: ForecastPoint[]
  curve?: ForecastPoint[]
  targets: ForecastTarget[]
  unsettled: boolean
  unsettledReason?: UnsettledReason
  confidence: '高' | '中' | '低'
  readingsUsed: number
  historySegments: number
  /** Minutes between the last reading and the anchor. */
  gapMinutes: number
  /** True when the record is old and the forecast is anchored at its end. */
  stale: boolean
  /** Minutes until this charge of wood stops pushing the temperature up. */
  stallMinutes?: number
  /** Highest predicted temperature still ahead in this charge. */
  peakTemperature?: number
  peakMinutes?: number
}

type Reading = Extract<Entry, { kind: 'temperature' }>
type Operation = Exclude<Entry, Reading | { kind: 'ignition' | 'cone' | 'finish' }>

const MINUTE = 60000
export const LIVE_WINDOW = 60 * MINUTE
const DOOR_DIP = { depth: 10, peakMinutes: 7 }
const RECOVERY_WINDOW = 30 * MINUTE
const TROUGH_MARGIN = 8

function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value))
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function readingsOf(firing: Firing, now: number): Reading[] {
  return firing.entries
    .filter((e): e is Reading => e.kind === 'temperature' && e.at <= now)
    .sort((a, b) => a.at - b.at)
}

/** Recency-weighted ramp rate (°C/min) and residual spread of recent readings. */
function recentTrend(readings: Reading[], last: Reading) {
  const window = readings
    .filter(r => last.at - r.at <= 120 * MINUTE)
    .slice(-12)
  if (window.length < 2) return { slope: undefined, spread: 12, used: window.length, span: 0 }
  const xs = window.map(r => (r.at - last.at) / MINUTE)
  const ys = window.map(r => r.value)
  const weights = xs.map(x => Math.exp(x / 25))
  const weightSum = weights.reduce((a, b) => a + b, 0)
  const meanX = xs.reduce((sum, x, i) => sum + x * weights[i], 0) / weightSum
  const meanY = ys.reduce((sum, y, i) => sum + y * weights[i], 0) / weightSum
  let numerator = 0
  let denominator = 0
  for (let i = 0; i < window.length; i++) {
    numerator += weights[i] * (xs[i] - meanX) * (ys[i] - meanY)
    denominator += weights[i] * (xs[i] - meanX) ** 2
  }
  const span = -xs[0]
  if (!denominator || span < 1) return { slope: undefined, spread: 12, used: window.length, span }
  // Two readings a minute apart make a noisy slope; shrink it toward flat.
  const slope = clamp(numerator / denominator, -6, 6) * (span / (span + 2))
  const residuals = window.map((r, i) => ys[i] - (last.value + slope * xs[i]))
  const spread = Math.sqrt(
    residuals.reduce((sum, r, i) => sum + weights[i] * r * r, 0) / weightSum,
  )
  return { slope, spread, used: window.length, span }
}

/** Median ramp rate of past firings while they were near this temperature. */
function historySlope(others: Firing[], temperature: number, now: number) {
  const slopes: number[] = []
  for (const firing of others) {
    const readings = readingsOf(firing, finishEntry(firing.entries, now)?.at ?? now)
    for (let i = 1; i < readings.length; i++) {
      const minutes = (readings[i].at - readings[i - 1].at) / MINUTE
      const midpoint = (readings[i].value + readings[i - 1].value) / 2
      if (minutes < 5 || minutes > 45) continue
      if (Math.abs(midpoint - temperature) > 100) continue
      slopes.push(clamp((readings[i].value - readings[i - 1].value) / minutes, -4, 5))
    }
  }
  return { slope: slopes.length >= 3 ? median(slopes) : undefined, segments: slopes.length }
}

interface OperationEffect {
  /** Temperature offset t minutes after the operation was logged. */
  offset: (t: number) => number
  at: number
  kind: 'fan' | 'damper' | 'door'
}

/** Effects of operations logged after the last reading; earlier ones are
 * already inside the measured trend. */
function dip(minutes: number, depth: number, peakMinutes: number) {
  const scaled = minutes / peakMinutes
  const taper = Math.max(0, scaled - 1) * 0.65
  return minutes <= 0 ? 0 : -depth * scaled * Math.exp(1 - scaled - taper)
}

function operationEffects(firing: Firing, last: Reading, anchorAt: number) {
  const effects: OperationEffect[] = []
  let previousVoltage: number | undefined
  for (const entry of firing.entries) {
    if (entry.at > anchorAt) continue
    if (entry.kind === 'fan' && !legacyFan(entry)) {
      const before = previousVoltage
      previousVoltage = entry.value
      if (entry.at <= last.at) continue
      const delta = entry.value - (before ?? 0)
      if (delta === 0 || (entry.confirmed && before === undefined)) continue
      const push = clamp(delta * 0.01, -1.2, 1.2)
      effects.push({
        at: entry.at,
        kind: 'fan',
        // The fan pushes the ramp after a lag of a few minutes.
        offset: t => (t <= 0 ? 0 : push * 12 * (1 - Math.exp(-t / 12)) ** 2),
      })
    } else if (entry.kind === 'door' && entry.value === '关闭' && entry.at > last.at) {
      const { depth, peakMinutes } = DOOR_DIP
      effects.push({
        at: entry.at,
        kind: entry.kind,
        offset: t => dip(t, depth, peakMinutes),
      })
    } else if (entry.kind === 'damper' && entry.at > last.at) {
      effects.push({ at: entry.at, kind: 'damper', offset: () => 0 })
    }
  }
  return effects
}

const unsettledLabels = { wood: '刚添柴', fan: '刚调风机', damper: '刚动闸板' } as const

function recentOperationReason(entry: Operation | undefined): UnsettledReason | undefined {
  if (!entry) return
  if (entry.kind === 'door') return entry.value === '关闭' ? '刚关窑门' : '窑门刚留缝'
  return unsettledLabels[entry.kind]
}

export function forecast(firing: Firing, others: Firing[], now = Date.now()): Forecast {
  const finish = finishEntry(firing.entries, now)
  if (finish) {
    return {
      status: 'finished', anchorAt: finish.at, points: [], targets: [],
      unsettled: false, confidence: '低', readingsUsed: 0, historySegments: 0,
      gapMinutes: 0, stale: true,
    }
  }

  const readings = readingsOf(firing, now)
  const last = readings.at(-1)
  if (!last) {
    return {
      status: 'need-temperature', anchorAt: now, points: [], targets: [],
      unsettled: false, confidence: '低', readingsUsed: 0, historySegments: 0,
      gapMinutes: 0, stale: false,
    }
  }

  let lastIndex = firing.entries.length - 1
  while (firing.entries[lastIndex].at > now) lastIndex--
  const lastEntryAt = firing.entries[lastIndex].at

  // For an old firing, forecast from the last entry, including subsequent operations.
  const stale = now - lastEntryAt > LIVE_WINDOW
  const anchorAt = stale ? lastEntryAt : now
  const gapMinutes = Math.max(0, (anchorAt - last.at) / MINUTE)

  const lastWood = firing.entries.filter(entry => entry.kind === 'wood' && entry.at <= anchorAt).at(-1)
  const charge = lastWood && woodTrajectory(firing, others, lastWood.at, last)
  const recovery = firing.entries.filter((entry): entry is Extract<Entry, { kind: 'door' }> =>
    entry.kind === 'door' && entry.value === '关闭' &&
    entry.at <= anchorAt && anchorAt - entry.at <= RECOVERY_WINDOW).at(-1)
  const before = recovery && readings.filter(reading => reading.at <= recovery.at &&
    recovery.at - reading.at <= RECOVERY_WINDOW)
  const preRecovery = before?.at(-1)
  const trend = before && preRecovery && !charge ? recentTrend(before, preRecovery) : recentTrend(readings, last)
  const history = charge ? { slope: undefined, segments: charge.count } : historySlope(others, last.value, anchorAt)
  const slope = trend.slope !== undefined && history.slope !== undefined
    ? trend.slope * 0.75 + history.slope * 0.25
    : trend.slope ?? history.slope ?? (preRecovery && last.at > preRecovery.at ? 0 : undefined)
  const recentOperations = firing.entries.filter((e): e is Operation =>
    (e.kind === 'wood' || (e.kind === 'fan' && !e.confirmed) || e.kind === 'damper' || e.kind === 'door') && e.at <= anchorAt && anchorAt - e.at <= 15 * MINUTE)
  const recentReason = recentOperationReason(recentOperations.at(-1))

  if (!charge && slope === undefined) {
    return {
      status: 'need-second-reading', anchorAt, lastReadingAt: last.at,
      lastReadingValue: last.value, current: last.value, points: [], targets: [],
      unsettled: !!recentReason, unsettledReason: recentReason, confidence: '低', readingsUsed: trend.used,
      historySegments: history.segments, gapMinutes, stale,
    }
  }

  const effects = operationEffects(firing, last, anchorAt)
  const profile = recovery && preRecovery && DOOR_DIP
  let measuredOffset = 0
  if (!charge && recovery && preRecovery && profile && last.at > recovery.at) {
    const passed = (last.at - recovery.at) / MINUTE
    const shapeAtReading = dip(passed, 1, profile.peakMinutes)
    const deficit = preRecovery.value + (slope ?? 0) * (last.at - preRecovery.at) / MINUTE - last.value
    const depth = clamp(deficit / Math.max(0.25, -shapeAtReading), 0, profile.depth * 2)
    measuredOffset = shapeAtReading * depth
    effects.push({ at: recovery.at, kind: recovery.kind, offset: t => dip(t, depth, profile.peakMinutes) })
  }
  const latestEffect = effects.filter(effect => effect.kind !== 'door').at(-1)
  const unsettledReason = recentReason ?? (latestEffect && latestEffect.kind !== 'door'
    ? unsettledLabels[latestEffect.kind] : undefined)
  const unsettled = !!unsettledReason

  const effectiveGap = gapMinutes
  const phase = charge?.phase(anchorAt) ?? 'unknown'
  const fallbackRise = (minutes: number) => (slope ?? 0) * 30 * (1 - Math.exp(-minutes / 30))
  const baseAt = (minutes: number) => {
    const fromReading = effectiveGap + minutes
    const offset = effects.reduce((sum, effect) =>
      sum + effect.offset((anchorAt - effect.at) / MINUTE + minutes), 0)
    return last.value + (charge ? charge.thermal(fromReading) : fallbackRise(fromReading)) + offset - measuredOffset
  }
  const offsets = [2, 10, 25].map(lead => calibrationOffset(firing, anchorAt, lead, phase))
  const centreAt = (minutes: number) => {
    const lead = effectiveGap + minutes
    const lower = lead < 10 ? 0 : 1
    const fraction = clamp((lead - (lower ? 10 : 2)) / (lower ? 15 : 8), 0, 1)
    const bias = offsets[lower] * (1 - fraction) + offsets[lower + 1] * fraction
    return clamp(baseAt(minutes) + Math.min(1, lead / 5) * bias, 0, 2000)
  }

  const baseHalf = charge ? 13 + (charge.sparse ? 8 : 0) + (charge.count < 3 ? 5 : 0)
    : 5 + Math.min(18, trend.spread)
    + (trend.used <= 2 ? 8 : trend.used === 3 ? 4 : trend.used >= 6 ? -2 : 0)
    + (trend.slope === undefined ? 12 : 0)
  const gapPenalty = Math.min(30, gapMinutes * 0.6)
  const eventPenalty = (unsettled ? 10 : 0)
    + (effects.some(e => e.kind === 'damper') ? 4 : 0)
    + (recentOperations.some(e => e.kind === 'door') ? 5 : 0)
  const halfWidth = (minutes: number) =>
    Math.max(8, Math.round((baseHalf + gapPenalty + eventPenalty + 0.4 * minutes) / 5) * 5)

  let troughFloor = 0
  if (recovery && profile) {
    const untilTrough = Math.max(0, profile.peakMinutes - (anchorAt - recovery.at) / MINUTE)
    const trough = readings.reduce((lowest, reading) => reading.at >= recovery.at ? Math.min(lowest, reading.value) : lowest,
      Math.min(centreAt(0), centreAt(untilTrough)))
    troughFloor = Math.max(0, trough - TROUGH_MARGIN)
  }

  const pointAt = (minutes: number): ForecastPoint => {
    const value = centreAt(minutes)
    const half = halfWidth(minutes)
    return {
      minutes,
      at: anchorAt + minutes * MINUTE,
      value: Math.round(value),
      low: Math.round(Math.min(value, Math.max(troughFloor, value - half))),
      high: Math.round(Math.min(2000, value + half)),
    }
  }
  const curve = Array.from({ length: 30 }, (_, i) => pointAt(i + 1))
  const points = FORECAST_HORIZONS.map(minutes => curve[minutes - 1])

  const current = centreAt(0)
  const targets = FORECAST_TARGETS.map(value => {
    if (current >= value) return { value, reached: true, minutes: 0 }
    let minutes: number | null = null
    for (let m = 0.25; m <= 240; m += 0.25) {
      if (centreAt(m) >= value) { minutes = Math.ceil(m); break }
    }
    return { value, reached: false, minutes }
  })

  let stallMinutes: number | undefined
  let peakMinutes: number | undefined
  if (charge) {
    peakMinutes = 0
    let acceleratingOrRising = charge.declining
    for (let minute = 0; minute <= 120; minute += 0.25) {
      const point = centreAt(minute)
      if (point > centreAt(peakMinutes)) peakMinutes = minute
      const nextRise = centreAt(minute + 1) - point
      if (nextRise >= 1) acceleratingOrRising = true
      if (!stale && stallMinutes === undefined && acceleratingOrRising && nextRise < 1
        && (charge.declining || effectiveGap + minute >= charge.pastAcceleration)
        && centreAt(minute + 2) - centreAt(minute + 1) <= nextRise) {
        stallMinutes = Math.ceil(minute)
      }
    }
  }

  const half30 = halfWidth(30)
  const confidence = gapMinutes > 30 || half30 > 45 ? '低' : half30 > 28 ? '中' : '高'

  return {
    status: 'ready',
    anchorAt,
    lastReadingAt: last.at,
    lastReadingValue: last.value,
    current: Math.round(current),
    baseCurrent: Math.round(clamp(baseAt(0), 0, 2000)),
    ratePer10: Math.round((centreAt(0.05) - current) * 2000) / 10,
    leadMinutes: gapMinutes,
    phase,
    woodAt: lastWood?.at,
    appliedCorrection: current - clamp(baseAt(0), 0, 2000),
    points,
    curve,
    targets,
    unsettled,
    unsettledReason,
    confidence,
    readingsUsed: charge?.used ?? trend.used,
    historySegments: history.segments,
    gapMinutes: Math.round(gapMinutes),
    stale,
    stallMinutes,
    peakMinutes,
    peakTemperature: peakMinutes === undefined ? undefined : Math.round(centreAt(peakMinutes)),
  }
}
