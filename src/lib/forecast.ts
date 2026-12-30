import { LATE_FIRE_TEMPERATURE, legacyFan, type Entry, type Firing } from './firing'
import { FORECAST_HORIZONS } from './forecastVerification'

// On-device forecast model. It recomputes from the firing record itself, so
// every new entry (temperature, wood, fan voltage, damper, door) updates the
// prediction immediately and it keeps working offline at the kiln.
//
// The centre line is the recent temperature trend (recency-weighted), blended
// with the median ramp rate of past firings at a similar temperature when
// those exist. Operations logged after the last reading bend the line with
// the kiln's known behaviour: adding wood dips first and recovers, a fan
// voltage change pushes the ramp after a lag. The damper's direction depends
// on the stage, so it only widens the interval. Intervals grow with horizon,
// data gaps and recent operations instead of pretending to be exact.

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
  status: 'ready' | 'need-temperature' | 'need-second-reading'
  anchorAt: number
  lastReadingAt?: number
  lastReadingValue?: number
  /** Estimated temperature at the anchor time. */
  current?: number
  /** Centre-line ramp rate, °C per 10 minutes. */
  ratePer10?: number
  points: ForecastPoint[]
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
  /** Predicted temperature when it stalls — the peak of this charge. */
  stallTemperature?: number
}

type Reading = Extract<Entry, { kind: 'temperature' }>
type Operation = Exclude<Entry, Reading | { kind: 'ignition' }>

const MINUTE = 60000
export const LIVE_WINDOW = 60 * MINUTE
const TARGETS = [1220, 1240]
// Heuristic offsets for wood additions without a subsequent reading.
const WOOD_DIP = {
  early: { depth: 15, peakMinutes: 7 },
  late: { depth: 25, peakMinutes: 5 },
}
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
    const readings = readingsOf(firing, now)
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
  kind: 'wood' | 'fan' | 'damper' | 'door'
}

/** Effects of operations logged after the last reading; earlier ones are
 * already inside the measured trend. */
function dip(minutes: number, depth: number, peakMinutes: number) {
  const scaled = minutes / peakMinutes
  const taper = Math.max(0, scaled - 1) * 0.65
  return minutes <= 0 ? 0 : -depth * scaled * Math.exp(1 - scaled - taper)
}

function recoveryProfile(kind: 'door' | 'wood', temperature: number) {
  if (kind === 'door') return DOOR_DIP
  return temperature >= LATE_FIRE_TEMPERATURE ? WOOD_DIP.late : WOOD_DIP.early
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
      const push = clamp(delta * 0.01, -1.2, 1.2)
      effects.push({
        at: entry.at,
        kind: 'fan',
        // The fan pushes the ramp after a lag of a few minutes.
        offset: t => (t <= 0 ? 0 : push * (t - 6 * (1 - Math.exp(-t / 6)))),
      })
    } else if ((entry.kind === 'wood' || (entry.kind === 'door' && entry.value === '关闭')) && entry.at > last.at) {
      const { depth, peakMinutes } = recoveryProfile(entry.kind, last.value)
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

  const recovery = firing.entries.filter((entry): entry is Extract<Entry, { kind: 'wood' | 'door' }> =>
    entry.at <= anchorAt && anchorAt - entry.at <= RECOVERY_WINDOW &&
    (entry.kind === 'wood' || (entry.kind === 'door' && entry.value === '关闭'))).at(-1)
  const before = recovery && readings.filter(reading => reading.at <= recovery.at &&
    recovery.at - reading.at <= RECOVERY_WINDOW)
  const preRecovery = before?.at(-1)
  // Pre-stoke trend only while the dip is still unfolding; once the charge
  // is burning, the measured post-stoke ramp is the truth.
  const trend = before && preRecovery && anchorAt - recovery.at <= 12 * MINUTE
    ? recentTrend(before, preRecovery) : recentTrend(readings, last)
  const history = historySlope(others, preRecovery?.value ?? last.value, now)
  let slope: number | undefined
  if (trend.slope !== undefined && history.slope !== undefined) {
    const historyWeight = trend.used >= 5 ? 0.2 : trend.used >= 3 ? 0.35 : 0.45
    slope = trend.slope * (1 - historyWeight) + history.slope * historyWeight
  } else {
    slope = trend.slope ?? history.slope
    // A measured dip alone cannot establish a cooling trend.
    if (slope === undefined && recovery && preRecovery && last.at > recovery.at) slope = 0
  }
  const recentOperations = firing.entries.filter((e): e is Operation =>
    e.kind !== 'temperature' && e.kind !== 'ignition' && e.at <= anchorAt && anchorAt - e.at <= 15 * MINUTE)
  const recentReason = recentOperationReason(recentOperations.at(-1))

  if (slope === undefined) {
    return {
      status: 'need-second-reading', anchorAt, lastReadingAt: last.at,
      lastReadingValue: last.value, current: last.value, points: [], targets: [],
      unsettled: !!recentReason, unsettledReason: recentReason, confidence: '低', readingsUsed: trend.used,
      historySegments: history.segments, gapMinutes, stale,
    }
  }

  const effects = operationEffects(firing, last, anchorAt)
  const profile = recovery && preRecovery && recoveryProfile(recovery.kind, preRecovery.value)
  let measuredOffset = 0
  if (recovery && preRecovery && profile && last.at > recovery.at) {
    const passed = (last.at - recovery.at) / MINUTE
    const shapeAtReading = dip(passed, 1, profile.peakMinutes)
    const deficit = preRecovery.value + slope * (last.at - preRecovery.at) / MINUTE - last.value
    const depth = clamp(deficit / Math.max(0.25, -shapeAtReading), 0, profile.depth * 2)
    measuredOffset = shapeAtReading * depth
    effects.push({ at: recovery.at, kind: recovery.kind, offset: t => dip(t, depth, profile.peakMinutes) })
  }
  const latestEffect = effects.filter(effect => effect.kind !== 'door').at(-1)
  const unsettledReason = recentReason ?? (latestEffect && latestEffect.kind !== 'door'
    ? unsettledLabels[latestEffect.kind] : undefined)
  const unsettled = !!unsettledReason

  // Extrapolating a long gap is guesswork; cap the centre line and let the
  // interval say so.
  const effectiveGap = Math.min(gapMinutes, 45)
  // One charge of wood burns in an S-curve: fresh wood is not yet burning
  // (temperature dips, handled by effects), then it catches and the ramp
  // steepens, then the charge is spent and the ramp flattens to a stop.
  // Scale the shape so today's measured slope is the rate right now.
  const lastWood = firing.entries.filter(e => e.kind === 'wood' && e.at <= anchorAt).at(-1)
  const woodAge = lastWood ? Math.min(45, (anchorAt - lastWood.at) / MINUTE) : 18
  const burnFactor = (age: number) =>
    (1 - Math.exp(-age / 7)) * Math.exp(-Math.max(0, age - 15) / 14)
  const nowFactor = Math.max(0.15, burnFactor(woodAge))
  const decayedRise = (minutes: number) => {
    if (slope <= 0) return slope * 30 * (1 - Math.exp(-minutes / 30))
    let area = 0
    let cooling = 0
    const steps = Math.max(1, Math.round(minutes))
    for (let i = 0; i < steps; i++) {
      const age = woodAge + (i + 0.5) * minutes / steps
      area += burnFactor(age) * minutes / steps
      // Charge spent: the kiln loses heat and the temperature falls,
      // faster the longer it goes without wood.
      cooling += Math.min(2, Math.max(0, age - 32) * 0.05) * minutes / steps
    }
    return slope / nowFactor * area - cooling
  }
  // Auto-calibration: every recorded temperature is compared with what was
  // predicted for that moment (tapped or not); the recent average error
  // shifts the whole centre line so the next prediction self-corrects.
  const calibrationOffset = (() => {
    const samples = (firing.calibrations ?? []).slice(-12)
    if (!samples.length) return 0
    let weight = 0, sum = 0
    samples.forEach((sample, index) => {
      const w = index + 1
      weight += w
      sum += w * (sample.actual - sample.predicted)
    })
    return clamp(sum / weight, -30, 30)
  })()
  const centreAt = (minutes: number) => {
    const fromReading = effectiveGap + minutes
    const offset = effects.reduce(
      (sum, effect) => sum + effect.offset((anchorAt - effect.at) / MINUTE + minutes), 0,
    )
    return clamp(last.value + decayedRise(fromReading) + offset - measuredOffset + calibrationOffset, 0, 2000)
  }

  const baseHalf = 5 + Math.min(18, trend.spread)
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

  const points = FORECAST_HORIZONS.map(minutes => {
    const value = centreAt(minutes)
    const half = halfWidth(minutes)
    return {
      minutes,
      at: anchorAt + minutes * MINUTE,
      value: Math.round(value),
      low: Math.round(Math.min(value, Math.max(troughFloor, value - half))),
      high: Math.round(Math.min(2000, value + half)),
    }
  })

  const current = centreAt(0)
  const targets = TARGETS.map(value => {
    if (current >= value) return { value, reached: true, minutes: 0 }
    let minutes: number | null = null
    for (let m = 1; m <= 240; m++) {
      if (centreAt(m) >= value) { minutes = m; break }
    }
    return { value, reached: false, minutes }
  })

  // One model for everything: the same S-curve that predicts the temperature
  // also says when this charge runs out — when the next 5 minutes gain
  // almost nothing, it is time to stoke, and that temperature is the peak.
  let stallMinutes: number | undefined
  let stallTemperature: number | undefined
  if (slope > 0 && !stale) {
    for (let m = 0; m <= 90; m++) {
      if (centreAt(m + 5) - centreAt(m) < 4) {
        stallMinutes = m
        stallTemperature = Math.round(centreAt(m))
        break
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
    ratePer10: Math.round(slope * 100) / 10,
    points,
    targets,
    unsettled,
    unsettledReason,
    confidence,
    readingsUsed: trend.used,
    historySegments: history.slope !== undefined ? history.segments : 0,
    gapMinutes: Math.round(gapMinutes),
    stale,
    stallMinutes,
    stallTemperature,
  }
}
