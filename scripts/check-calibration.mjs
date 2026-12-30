import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import 'fake-indexeddb/auto'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { forecast } = await vite.ssrLoadModule('/src/lib/forecast.ts')
const { calibrationOffset, calibrationSummary } = await vite.ssrLoadModule('/src/lib/calibration.ts')
const { backupFile, readBackup } = await vite.ssrLoadModule('/src/lib/backup.ts')
const { append, restoreFirings, reviseEntry } = await vite.ssrLoadModule('/src/lib/storage.ts')

const minute = 60_000
const start = Date.UTC(2026, 0, 2, 10)
const temperature = (minutes, value) =>
  ({ id: '1-2-3-' + minutes, at: start + minutes * minute, kind: 'temperature', value })
let nextFiring = 0
const firing = (entries = [temperature(0, 600), temperature(5, 620)]) => ({
  id: '2-2-2-' + ++nextFiring, name: '试烧', date: '2026-01-02', started: start, entries,
})

async function seed(entries) {
  const initial = firing(entries)
  await restoreFirings([initial])
  return initial
}

test('a persistent baseline bias converges even after the displayed prediction has been corrected', async () => {
  let kiln = await seed()
  let previous = 0
  for (let minutes = 10; minutes <= 75; minutes += 5) {
    const at = start + minutes * minute
    const estimate = forecast(kiln, [], at)
    const reading = temperature(minutes, estimate.baseCurrent + 20)
    kiln = (await append(kiln.id, reading, 'live')).firing
    assert.deepEqual(kiln.calibrations.at(-1), {
      entryId: reading.id, at, predicted: estimate.current, actual: reading.value, used: false,
      basePrediction: estimate.baseCurrent, leadMinutes: 5, phase: 'unknown',
    })
    const offset = calibrationOffset(kiln, at)
    assert.ok(offset >= previous - 0.5 && offset <= 20)
    previous = offset
    assert.equal(forecast(kiln, [], at).current, reading.value)
  }
  assert.ok(previous > 10)
  const summary = calibrationSummary(kiln)
  assert.equal(summary.manual, 14)
  assert.ok(Math.abs(summary.latest.actual - summary.latest.predicted) <= 10)
  assert.ok(summary.averageError < 16)
  assert.equal(calibrationOffset(kiln, start + 196 * minute), 0)
})

test('an extreme error is bounded in both directions', async () => {
  for (const [value, offset] of [[2000, 1], [0, -1]]) {
    let kiln = await seed()
    const reading = temperature(10, value)
    kiln = (await append(kiln.id, reading, 'live')).firing
    assert.ok(calibrationOffset(kiln, reading.at) * offset > 0)
    assert.ok(Math.abs(calibrationOffset(kiln, reading.at)) <= 7.5)
  }
})

test('using a prediction, wood dips are downweighted and a long gap does not train', async () => {
  let kiln = await seed()
  const predictedInput = temperature(10, 630)
  kiln = (await append(kiln.id, predictedInput, 'live', { used: true, others: [] })).firing
  assert.equal(kiln.calibrations.at(-1).used, true)
  assert.equal(kiln.calibrations.at(-1).basePrediction, undefined)

  await append(kiln.id, { id: '5-5-5-5', kind: 'wood', at: start + 11 * minute }, 'live')
  const recovery = temperature(17, 610)
  kiln = (await append(kiln.id, recovery, 'live')).firing
  assert.equal(kiln.calibrations.at(-1).phase, 'dip')
  assert.ok(Number.isFinite(kiln.calibrations.at(-1).basePrediction))
  const afterGap = temperature(53, 650)
  kiln = (await append(kiln.id, afterGap, 'live')).firing
  assert.equal(kiln.calibrations.at(-1).basePrediction, undefined)
  assert.equal(calibrationSummary(kiln).used, 1)
  assert.equal(calibrationSummary(kiln).manual, 2)
  assert.ok(Math.abs(calibrationOffset(kiln, afterGap.at, 7, 'dip')) < 3)
  await append(kiln.id, temperature(54, 652), 'live')
  await append(kiln.id, { id: '5-5-5-6', kind: 'wood', at: start + 55 * minute }, 'live')
  kiln = (await append(kiln.id, temperature(66, 660), 'live')).firing
  assert.ok(Number.isFinite(kiln.calibrations.at(-1).basePrediction))
})

test('unavailable forecasts and backfills save the temperature without a comparison', async () => {
  let kiln = await seed([])
  for (const minutes of [0, 5, 80]) {
    kiln = (await append(kiln.id, temperature(minutes, 600), 'live')).firing
    assert.equal(kiln.calibrations, undefined)
  }
  const historical = temperature(10, 640)
  assert.equal(forecast(kiln, [], historical.at).status, 'ready')
  kiln = (await append(kiln.id, historical, 'backfill')).firing
  assert.equal(kiln.calibrations, undefined)
  assert.equal(kiln.entries.length, 4)
})

test('editing recalculates the comparison, moving or deleting removes it, and a backfilled stoke stops learning', async () => {
  let kiln = await seed()
  const reading = temperature(10, 650)
  kiln = (await append(kiln.id, reading, 'live')).firing
  const original = kiln.calibrations[0]
  const edited = { ...reading, value: 670 }
  kiln = await reviseEntry(kiln.id, reading, edited)
  assert.deepEqual(kiln.calibrations, [{ ...original, actual: edited.value }])
  assert.ok(calibrationOffset(kiln, edited.at) > 0)
  kiln = (await append(kiln.id, { id: '5-5-5-5', kind: 'wood', at: start + 2 * minute }, 'backfill')).firing
  assert.equal(kiln.calibrations.length, 1)
  assert.equal(calibrationOffset(kiln, edited.at), 0)
  kiln = await reviseEntry(kiln.id, edited, { ...edited, at: edited.at + minute })
  assert.deepEqual(kiln.calibrations, [])
  const later = temperature(20, 680)
  kiln = (await append(kiln.id, later, 'live')).firing
  assert.equal(kiln.calibrations.length, 1)
  kiln = await reviseEntry(kiln.id, later, null)
  assert.deepEqual(kiln.calibrations, [])
})

test('backup preserves linked comparisons and safely links legacy comparisons without training on them', async () => {
  let kiln = await seed()
  kiln = (await append(kiln.id, temperature(10, 655), 'live')).firing
  assert.deepEqual(readBackup(await backupFile([kiln]).text()), [kiln])

  const latest = kiln.entries.at(-1)
  const legacy = { at: latest.at - 1, predicted: 620, actual: latest.value, used: false }
  const raw = samples => JSON.stringify({ format: 'kiln-log', version: 1, firings: [{ ...kiln, calibrations: samples }] })
  const [restored] = readBackup(raw([legacy, legacy, { ...legacy, at: latest.at - minute }]))
  assert.deepEqual(restored.calibrations, [{ ...legacy, at: latest.at, entryId: latest.id }])
  assert.equal(calibrationOffset(restored, latest.at), 0)
  assert.throws(() => readBackup(raw([{ ...legacy, basePrediction: 630 }])), /Invalid kiln-log backup/)
  assert.throws(() => readBackup(raw([{ ...legacy, entryId: latest.id, basePrediction: 2001 }])), /Invalid kiln-log backup/)
})

test('firing totals keep comparisons beyond the training window and the old storage cap', async () => {
  const entries = Array.from({ length: 201 }, (_, i) => temperature(i, 600))
  let kiln = firing(entries)
  kiln.calibrations = entries.slice(1).map(entry => ({
    entryId: entry.id, at: entry.at, actual: entry.value, predicted: 600, used: true,
  }))
  await restoreFirings([kiln])
  kiln = (await append(kiln.id, temperature(201, 601), 'live')).firing
  assert.equal(calibrationSummary(kiln).used, 200)
  assert.equal(calibrationSummary(kiln).manual, 1)
})
