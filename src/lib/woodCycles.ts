import { CONE_CHECK_TEMPERATURE, type Entry } from './firing'

type Reading = Extract<Entry, { kind: 'temperature' }>

const MINUTE_MS = 60_000
const BOUNDARY_WINDOW_MS = 10 * MINUTE_MS

interface WoodCycle {
  startAt: number
  endAt: number
  startTemperature: number
  minutes: number
  gain: number
  lowest: number
  peakAboveEnd: number
}

function nearBoundary(reading: Reading | undefined, at: number): reading is Reading {
  return !!reading && at - reading.at <= BOUNDARY_WINDOW_MS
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

  return { enoughWood, previous: cycles.at(-1), coneCheck }
}

export type WoodCycles = ReturnType<typeof woodCycles>
