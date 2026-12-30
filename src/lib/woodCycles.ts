import { CONE_CHECK_TEMPERATURE, LATE_FIRE_TEMPERATURE, type Entry } from './firing'
import { LIVE_WINDOW } from './forecast'

type Reading = Extract<Entry, { kind: 'temperature' }>

const MINUTE_MS = 60_000
const BOUNDARY_WINDOW_MS = 10 * MINUTE_MS
const TEMPERATURE_BAND = 100
const HISTORY_CYCLES = 3

interface WoodCycle {
  startAt: number
  endAt: number
  startTemperature: number
  minutes: number
  gain: number
  lowest: number
  peakAboveEnd: number
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function nearBoundary(reading: Reading | undefined, at: number): reading is Reading {
  return !!reading && at - reading.at <= BOUNDARY_WINDOW_MS
}

export function nextWoodTiming(startAt: number, cycleMinutes: number, now: number) {
  const nextWoodAt = startAt + Math.round(cycleMinutes * MINUTE_MS)
  return { nextWoodAt, minutesUntilWood: Math.max(0, Math.ceil((nextWoodAt - now) / MINUTE_MS)) }
}

export function woodCycles(entries: Entry[], now: number) {
  const readings = entries.filter((entry): entry is Reading => entry.kind === 'temperature' && entry.at <= now)
  const wood = entries.filter(entry => entry.kind === 'wood' && entry.at <= now)
  const enoughWood = wood.length >= 2
  const coneCheck = readings.some(reading => reading.value >= CONE_CHECK_TEMPERATURE)
  if (!enoughWood) return coneCheck ? { enoughWood, coneCheck } : { enoughWood }

  const cycles: WoodCycle[] = []
  let index = 0
  let start = wood[0].at
  let baseline: Reading | undefined
  let firstReading = 0
  for (const addition of wood) {
    while (index < readings.length && readings[index].at <= addition.at) index++
    const boundary = readings[index - 1]
    if (baseline && nearBoundary(boundary, addition.at) && boundary.at > start) {
      let lowest = baseline.at === start ? baseline.value : boundary.value
      let peak = lowest
      for (let i = firstReading; i < index; i++) {
        lowest = Math.min(lowest, readings[i].value)
        peak = Math.max(peak, readings[i].value)
      }
      cycles.push({
        startAt: start, endAt: addition.at, startTemperature: baseline.value,
        minutes: (addition.at - start) / MINUTE_MS, gain: boundary.value - baseline.value,
        lowest, peakAboveEnd: peak - boundary.value,
      })
    }
    start = addition.at
    baseline = nearBoundary(boundary, start) ? boundary : undefined
    firstReading = index
  }

  const previous = cycles.at(-1)
  const latest = readings.at(-1)
  if (coneCheck) return { enoughWood, previous, coneCheck }
  if (!baseline || !latest || now - Math.max(start, latest.at) > LIVE_WINDOW) return { enoughWood, previous }

  const temperature = Math.max(baseline.value, latest.value)
  const lateFire = temperature >= LATE_FIRE_TEMPERATURE
  const banded = cycles.filter(cycle => Math.abs(cycle.startTemperature - temperature) < TEMPERATURE_BAND &&
    (cycle.startTemperature >= LATE_FIRE_TEMPERATURE) === lateFire).slice(-HISTORY_CYCLES)
  const similar = banded.length ? banded : cycles.slice(-HISTORY_CYCLES)
  if (!similar.length) return { enoughWood, previous }

  const typicalMinutes = median(similar.map(cycle => cycle.minutes))
  const gains = similar.map(cycle => cycle.gain)
  const historyGain = median(gains)
  let gain = historyGain
  let cycleMinutes = typicalMinutes
  const currentReadings = readings.slice(firstReading)
  if (latest.at > start && nearBoundary(latest, now)) {
    const low = currentReadings.reduce((lowest, reading) => reading.value <= lowest.value ? reading : lowest, latest)
    const trendMinutes = (latest.at - low.at) / MINUTE_MS
    if (trendMinutes >= 1) {
      const recoveryRate = (latest.value - low.value) / trendMinutes
      if (recoveryRate > 0 && historyGain > 0) {
        const remainingGain = Math.max(0, baseline.value + historyGain - latest.value)
        const trendDuration = (latest.at - start) / MINUTE_MS + remainingGain / recoveryRate
        const adjustmentLimit = typicalMinutes / 4
        cycleMinutes += Math.max(-adjustmentLimit, Math.min(adjustmentLimit, (trendDuration - typicalMinutes) / 3))
      }
      const trendGain = latest.value - baseline.value + recoveryRate * nextWoodTiming(start, cycleMinutes, now).minutesUntilWood
      // Keep a short recovery burst from dominating a whole-cycle estimate.
      const trendAdjustment = Math.max(5, Math.abs(historyGain) / 2)
      gain += Math.max(-trendAdjustment, Math.min(trendAdjustment, trendGain - historyGain)) / 3
    }
  }

  const spread = Math.ceil((Math.max(...gains) - Math.min(...gains)) / 2)
  const halfRange = !lateFire ? Math.max(5, spread)
    : Math.max(2, Math.min(Math.max(4, spread), 5 - (temperature - LATE_FIRE_TEMPERATURE) / TEMPERATURE_BAND))
  const gainLow = Math.round(gain - halfRange)
  const gainHigh = Math.round(gain + halfRange)
  const observedPeak = currentReadings.reduce((peak, reading) => Math.max(peak, reading.value), baseline.value)
  return {
    enoughWood, previous,
    prediction: {
      gainLow, gainHigh,
      peak: Math.round(Math.max(observedPeak, baseline.value + gain + median(similar.map(cycle => cycle.peakAboveEnd)))),
      temperatureAtWood: {
        low: Math.max(0, Math.min(2000, baseline.value + gainLow)),
        high: Math.max(0, Math.min(2000, baseline.value + gainHigh)),
      },
      ...nextWoodTiming(start, cycleMinutes, now),
    },
  }
}

export type WoodCycles = ReturnType<typeof woodCycles>
