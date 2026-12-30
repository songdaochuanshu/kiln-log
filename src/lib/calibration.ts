import type { Calibration, CalibrationPhase, Entry, Firing } from './firing'

const MINUTE = 60_000
const MAX_READING_GAP = 30 * MINUTE
const DOOR_WINDOW = 10 * MINUTE
const OPERATION_WINDOW = 5 * MINUTE
const MAX_SAMPLE_AGE = 120 * MINUTE
const MAX_OFFSET = 30

type Reading = Extract<Entry, { kind: 'temperature' }>

function reconciledSamples(firing: Firing): Calibration[] | undefined {
  const samples = firing.calibrations
  if (!samples?.length) return samples
  const readings = firing.entries.filter((entry): entry is Reading => entry.kind === 'temperature')
  const byId = new Map(readings.map(entry => [entry.id, entry]))
  const linked = new Set(samples.map(sample => sample.entryId))
  const seen = new Set<string>()
  const kept: Calibration[] = []
  for (const sample of samples) {
    // The first release stamped the comparison just before stamping the entry.
    const matches = sample.entryId ? [] : readings.filter(entry =>
      entry.at >= sample.at && entry.at - sample.at <= 1000 && entry.value === sample.actual)
    const entry = sample.entryId ? byId.get(sample.entryId) : matches.length === 1 ? matches[0] : undefined
    if (!entry || seen.has(entry.id) || (sample.entryId ? entry.at !== sample.at : linked.has(entry.id))) continue
    seen.add(entry.id)
    kept.push(sample.entryId === entry.id && sample.actual === entry.value ? sample
      : { ...sample, entryId: entry.id, at: entry.at, actual: entry.value })
  }
  kept.sort((a, b) => a.at - b.at)
  return kept.length === samples.length && kept.every((sample, index) => sample === samples[index]) ? samples : kept
}

export function reconcileCalibrations<T extends Firing>(firing: T): T {
  const calibrations = reconciledSamples(firing)
  return calibrations === firing.calibrations ? firing : { ...firing, calibrations }
}

// Callers with an ordered timeline can stop at the bounds of the lookback.
export function canLearnCalibration(entries: Entry[], at: number, entryId: string) {
  let hasPriorReading = false
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]
    const age = at - entry.at
    if (age < 0) continue
    if (age > MAX_READING_GAP) break
    if (entry.kind === 'temperature' && entry.id !== entryId && !hasPriorReading) {
      if (age <= 0) return false
      hasPriorReading = true
    }
    if (entry.kind === 'door' && entry.value === '关闭') {
      if (age <= DOOR_WINDOW) return false
    } else if (age <= OPERATION_WINDOW && (entry.kind === 'door' || entry.kind === 'fan' || entry.kind === 'damper')) {
      return false
    }
  }
  return hasPriorReading
}

export function calibrationOffset(firing: Firing, at: number, lead = 2, phase: CalibrationPhase = 'unknown') {
  const samples = firing.calibrations ?? []
  const usedMinutes = new Set<number>()
  let weightedError = 0
  let weight = 3
  for (let i = samples.length - 1; i >= 0 && usedMinutes.size < 12; i--) {
    const sample = samples[i]
    const age = at - sample.at
    if (age > MAX_SAMPLE_AGE) break
    if (age < 0 || sample.used || sample.basePrediction === undefined || !sample.entryId ||
      !canLearnCalibration(firing.entries, sample.at, sample.entryId)) continue
    if (sample.phase !== undefined) {
      const wood = firing.entries.filter(entry => entry.kind === 'wood' && entry.at <= sample.at).at(-1)
      if (wood?.at !== sample.woodAt) continue
    }
    const minute = Math.floor(sample.at / MINUTE)
    if (usedMinutes.has(minute)) continue
    usedMinutes.add(minute)
    const leadWeight = Math.exp(-Math.abs((sample.leadMinutes ?? 5) - lead) / 7)
    const phaseWeight = sample.phase === phase ? 1 : sample.phase === undefined || sample.phase === 'unknown' ? 0.5 : 0.25
    const dipWeight = sample.phase === 'dip' ? 0.25 : 1
    const w = leadWeight * phaseWeight * dipWeight * Math.exp(-age / (60 * MINUTE))
    const error = sample.actual - sample.basePrediction
    weightedError += w * Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, error))
    weight += w
  }
  return weightedError / weight
}

export function calibrationSummary(firing: Firing) {
  const samples = firing.calibrations ?? []
  let used = 0
  let error = 0
  for (const sample of samples) {
    if (sample.used) used++
    error += sample.actual - sample.predicted
  }
  return { latest: samples.at(-1), used, manual: samples.length - used, averageError: error / (samples.length || 1) }
}
