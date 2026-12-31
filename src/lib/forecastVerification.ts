import { finishEntry, type Entry } from './firing'

export const FORECAST_HORIZONS = [10, 15, 30] as const
export const FORECAST_SOURCES = ['Agnes', 'Gemini', '本机'] as const
export type ForecastSource = typeof FORECAST_SOURCES[number]

export interface ForecastRange {
  minutes: number
  low: number
  high: number
}

export interface ForecastSnapshot {
  source: ForecastSource
  issuedAt: number
  anchorAt: number
  points: ForecastRange[]
}

const MINUTE = 60_000
const MATCH_WINDOW = 3 * MINUTE
type Reading = Extract<Entry, { kind: 'temperature' }>

export function validForecastRanges(points: ForecastRange[]) {
  // The old snapshot format may carry an interpolated 1-minute point.
  const horizons = points?.[0]?.minutes === 1 ? [1, ...FORECAST_HORIZONS] : [...FORECAST_HORIZONS]
  return Array.isArray(points) && points.length === horizons.length &&
    points.every((point, index) => point && point.minutes === horizons[index] &&
      Number.isFinite(point.low) && Number.isFinite(point.high) &&
      point.low >= 0 && point.high <= 2000 && point.low <= point.high)
}

export function forecastSnapshot(
  source: ForecastSource, issuedAt: number, anchorAt: number, points: ForecastRange[],
): ForecastSnapshot {
  const ranges = points.map(({ minutes, low, high }) => ({ minutes, low, high }))
  return { source, issuedAt, anchorAt, points: ranges }
}

export function appendForecastSnapshot(snapshots: ForecastSnapshot[], snapshot: ForecastSnapshot) {
  if (snapshots.some(saved => saved.source === snapshot.source && saved.issuedAt === snapshot.issuedAt &&
    saved.anchorAt === snapshot.anchorAt && saved.points.length === snapshot.points.length && saved.points.every(({ low, high }, i) =>
      low === snapshot.points[i].low && high === snapshot.points[i].high))) return snapshots
  return [...snapshots, snapshot]
}

function closestReading(readings: Reading[], dueAt: number, issuedAt: number) {
  let left = 0
  let right = readings.length
  while (left < right) {
    const middle = Math.floor((left + right) / 2)
    if (readings[middle].at < dueAt) left = middle + 1
    else right = middle
  }
  const before = readings[left - 1]
  const after = readings[left]
  const nearest = before && before.at >= issuedAt && (!after || dueAt - before.at <= after.at - dueAt)
    ? before : after
  if (nearest && Math.abs(nearest.at - dueAt) <= MATCH_WINDOW) return nearest
}

interface Check {
  snapshot: ForecastSnapshot
  point: ForecastRange
  dueAt: number
  actual: number
  hit: boolean
  error: number
}

export function verifyForecasts(snapshots: ForecastSnapshot[], entries: Entry[], now: number) {
  const finish = finishEntry(entries, now)
  const readings = entries.filter((entry): entry is Reading => entry.kind === 'temperature' &&
    entry.at <= now && (!finish || entry.at < finish.at))
  let latest: Check | undefined
  let count = 0
  let hits = 0
  let errorSum = 0
  let nextDue = Infinity
  for (const snapshot of snapshots) {
    if (snapshot.issuedAt > now) continue
    for (const point of snapshot.points) {
      const dueAt = snapshot.anchorAt + point.minutes * MINUTE
      if (dueAt <= snapshot.issuedAt || (finish && dueAt >= finish.at)) continue
      if (dueAt > now) {
        nextDue = Math.min(nextDue, dueAt)
        continue
      }
      const reading = closestReading(readings, dueAt, snapshot.issuedAt)
      if (!reading) continue
      const actual = reading.value
      const hit = actual >= point.low && actual <= point.high
      const error = actual - (point.low + point.high) / 2
      count++
      if (hit) hits++
      errorSum += error
      if (!latest || snapshot.issuedAt > latest.snapshot.issuedAt ||
        (snapshot.issuedAt === latest.snapshot.issuedAt && dueAt >= latest.dueAt)) {
        latest = { snapshot, point, dueAt, actual, hit, error }
      }
    }
  }
  return {
    latest, count, hits,
    averageError: count ? errorSum / count : 0,
    waitingMinutes: Number.isFinite(nextDue) ? Math.ceil((nextDue - now) / MINUTE) : undefined,
  }
}
