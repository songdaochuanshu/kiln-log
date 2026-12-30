import { LATE_FIRE_TEMPERATURE, finishEntry, type Entry, type Firing } from './firing'

type Reading = Extract<Entry, { kind: 'temperature' }>
const MINUTE = 60_000
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
const smooth = (value: number) => {
  const x = clamp(value, 0, 1)
  return x * x * (3 - 2 * x)
}

interface Shape {
  depth: number
  trough: number
  gain: number
  duration: number
  cooling: number
}

function dip(age: number, trough: number) {
  const x = Math.max(0, age) / trough
  return -x * Math.exp(1 - x - 0.65 * Math.max(0, x - 1))
}

function heat(age: number, shape: Shape) {
  return smooth((age - shape.trough * 0.45) / (shape.duration - shape.trough * 0.45))
}

function change(age: number, shape: Shape) {
  const spent = Math.max(0, age - shape.duration)
  return shape.depth * dip(age, shape.trough) + shape.gain * heat(age, shape)
    - shape.cooling * spent * spent / (1 + spent / 30)
}

function readingsBetween(entries: Entry[], start: number, end: number) {
  return entries.filter((entry): entry is Reading =>
    entry.kind === 'temperature' && entry.at > start && entry.at <= end)
}

// Give each minute one vote regardless of how often the operator records.
function minuteReadings(readings: Reading[]) {
  const groups = new Map<number, Reading>()
  for (const reading of readings) groups.set(Math.floor(reading.at / MINUTE), reading)
  return [...groups.values()]
}

function independentEntries(firing: Firing) {
  const used = new Set(firing.calibrations?.filter(sample => sample.used).map(sample => sample.entryId))
  return firing.entries.filter(entry => !used.has(entry.id))
}

function fitHistory(firings: Firing[], temperature: number, cutoff: number) {
  const late = smooth((temperature - LATE_FIRE_TEMPERATURE + 50) / 100)
  const prior: Shape = { depth: 16 + 9 * late, trough: 7 - 2 * late, gain: 64 - 4 * late, duration: 34, cooling: 0.035 }
  const cycles = firings.flatMap(firing => {
    const finish = finishEntry(firing.entries, cutoff)
    const entries = independentEntries(firing).filter(entry => entry.at <= cutoff && (!finish || entry.at <= finish.at))
    const wood = entries.filter(entry => entry.kind === 'wood')
    return wood.slice(1).flatMap((end, i) => {
      const start = wood[i].at
      const baseline = entries.filter((entry): entry is Reading =>
        entry.kind === 'temperature' && entry.at <= start && start - entry.at <= 10 * MINUTE).at(-1)
      if (!baseline || end.at - start < 8 * MINUTE) return []
      const data = minuteReadings(readingsBetween(entries, start, end.at))
      if (data.length < 3 || data.at(-1)!.at - data[0].at < 8 * MINUTE) return []
      return [{ at: end.at, temperature: baseline.value, data: data.map(reading => ({
        age: (reading.at - start) / MINUTE, rise: reading.value - baseline.value,
      })) }]
    })
  }).sort((a, b) => b.at - a.at).slice(0, 24)

  if (!cycles.length) return { shape: prior, count: 0 }
  const limits = {
    depth: [5, 100, 10], trough: [2, 15, 2], gain: [10, 200, 25], duration: [15, 85, 8], cooling: [0.005, 0.2, 0.02],
  } satisfies Record<keyof Shape, number[]>
  const keys = Object.keys(limits) as (keyof Shape)[]
  const loss = (shape: Shape) => {
    let total = keys.reduce((sum, key) => sum + 24 * ((shape[key] - prior[key]) / limits[key][2]) ** 2, 0)
    for (const cycle of cycles) {
      const distance = Math.abs(temperature - cycle.temperature)
      const sharing = cycles.length < 5 ? 0.65 : 0.25
      const weight = sharing + (1 - sharing) * Math.exp(-distance / 120)
      total += weight * cycle.data.reduce((sum, point) => {
        const error = Math.abs(point.rise - change(point.age, shape))
        return sum + (error <= 12 ? error ** 2 : 24 * error - 144)
      }, 0) / cycle.data.length
    }
    return total
  }

  let shape = prior
  let score = loss(shape)
  for (const scale of [1, 0.5, 0.25, 0.125]) {
    for (const key of keys) {
      const [low, high, step] = limits[key]
      const value = shape[key]
      for (const direction of [-1, 1]) {
        const candidate = { ...shape, [key]: clamp(value + direction * scale * step, low, high) }
        const next = loss(candidate)
        if (next < score) { score = next; shape = candidate }
      }
    }
  }
  return { shape, count: cycles.length }
}

export function woodTrajectory(firing: Firing, others: Firing[], woodAt: number, last: Reading) {
  const independent = independentEntries(firing)
  const baseline = independent.filter((entry): entry is Reading =>
    entry.kind === 'temperature' && entry.at <= woodAt && woodAt - entry.at <= 10 * MINUTE).at(-1)
  const measured = minuteReadings(readingsBetween(independent, woodAt, last.at))
  let low: Reading | undefined
  let recovered = false
  for (const reading of measured) {
    if (!low || reading.value <= low.value) low = reading
    else if (reading.at - low.at >= 0.5 * MINUTE && reading.value - low.value >= 2) {
      recovered = true
      break
    }
  }
  const age = (last.at - woodAt) / MINUTE
  const { shape, count } = fitHistory([firing, ...others], baseline?.value ?? last.value, woodAt)

  if (baseline && low && baseline.value - low.value >= 2) {
    const lowAge = (low.at - woodAt) / MINUTE
    if (lowAge >= 0.5) {
      shape.trough = clamp(lowAge, 2, 15)
      shape.depth = clamp(baseline.value - low.value + shape.gain * heat(lowAge, shape), 5, 100)
    }
  }

  // Before a measured rebound, downward observations only fit the dip.
  // Once it rebounds, a sparse pair estimates an interval average. Dense
  // records use the median of pairwise slopes over the latest few minutes.
  const recovery = recovered && low ? measured.filter(reading => reading.at >= low.at).slice(-8) : []
  const recent = recovery.filter(reading => last.at - reading.at <= 6 * MINUTE)
  const ramp = recent.length >= 2 ? recent : recovery.slice(-2)
  const slopes = ramp.flatMap((end, index) => ramp.slice(0, index).flatMap(start => {
    const elapsed = (end.at - start.at) / MINUTE
    return elapsed >= 0.75 ? [(end.value - start.value) / elapsed] : []
  })).sort((a, b) => a - b)
  const observedRate = slopes.length ? clamp(slopes[Math.floor(slopes.length / 2)], -8, 10) : undefined
  const slopeSpan = ramp.length >= 2 ? (ramp.at(-1)!.at - ramp[0].at) / MINUTE : 0
  const rateAdjustment = observedRate === undefined ? 0
    : (observedRate - (change(age + 0.05, shape) - change(age, shape)) / 0.05)
      * clamp(slopeSpan / (slopeSpan + 2), 0, 0.95)
  const decay = Math.max(2, (shape.duration - Math.max(0, age)) / 3)
  const thermal = (fromReading: number) => change(age + fromReading, shape) - change(age, shape)
    + rateAdjustment * decay * (1 - Math.exp(-fromReading / decay))

  return {
    thermal, count, used: Math.max(1, ramp.length), sparse: observedRate === undefined || slopeSpan > 8,
    declining: recovered && (observedRate ?? 1) < 1,
    phase: (at: number) => {
      const minutes = (at - woodAt) / MINUTE
      if (!recovered && minutes < shape.duration) return 'dip' as const
      return minutes >= shape.duration || (recovered && (observedRate ?? 1) < 1) ? 'tail' as const : 'rise' as const
    },
    pastAcceleration: Math.max(0, (shape.duration + shape.trough * 0.45) / 2 - age),
  }
}
