import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import 'fake-indexeddb/auto'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { append, restoreFirings, reviseEntry } = await vite.ssrLoadModule('/src/lib/storage.ts')
const { backupFile, readBackup } = await vite.ssrLoadModule('/src/lib/backup.ts')
const { parseSync } = await vite.ssrLoadModule('/src/lib/syncData.ts')
const { csvFile } = await vite.ssrLoadModule('/src/lib/export.ts')
const { forecast } = await vite.ssrLoadModule('/src/lib/forecast.ts')
const { verifyForecasts } = await vite.ssrLoadModule('/src/lib/forecastVerification.ts')
const { curveSummary } = await vite.ssrLoadModule('/src/lib/curve.ts')
const { peak } = await vite.ssrLoadModule('/src/lib/firing.ts')

const started = Date.UTC(2026, 11, 31, 0)
const minute = 60_000
const at = minutes => started + minutes * minute
const event = (minutes, action, index = minutes) => ({ ...action, at: at(minutes), id: '1-2-3-' + index })
const temperature = (minutes, value) => event(minutes, { kind: 'temperature', value })
const base = (id, entries) => ({ id, name: '试烧', date: '2026-12-31', started, updatedAt: started, entries })

test('finish recorded concurrently has one winner; backfill and edits remain available', async () => {
  const firing = base('4-5-6-1', [event(0, { kind: 'ignition' }), temperature(10, 1205)])
  await restoreFirings([firing])
  const finish = event(20, { kind: 'finish' })
  const writes = await Promise.allSettled([
    append(firing.id, finish, 'backfill'),
    append(firing.id, event(21, { kind: 'finish' }), 'live'),
  ])
  assert.equal(writes.filter(result => result.status === 'fulfilled').length, 1)
  assert.match(writes[1].reason.message, /已驻火/)

  const cone = event(19, { kind: 'cone', value: '未倒' })
  await append(firing.id, cone, 'backfill')
  const revised = { ...cone, value: '倒了' }
  await reviseEntry(firing.id, cone, revised)
  const moved = { ...finish, at: at(22) }
  await reviseEntry(firing.id, finish, moved)
  const heat = await append(firing.id, temperature(25, 1245), 'live')
  const previous = await append(firing.id, temperature(21, 1222), 'backfill')
  assert.deepEqual(heat.reminders, [])
  assert.equal(heat.stoke, undefined)
  assert.equal(heat.missedWood, undefined)
  assert.equal(previous.firing.calibrations, undefined)
  assert.equal(peak(previous.firing, moved.at), 1222)
  assert.ok(previous.firing.entries.some(entry => entry.kind === 'cone' && entry.value === '倒了'))
  assert.equal(forecast(previous.firing, [], at(25)).status, 'finished')
  assert.match(curveSummary(previous.firing, at(30), true), /驻火.*22 分钟/)
})

test('finish ends forecast verification and model guidance at its timestamp', () => {
  const firing = base('4-5-6-2', [
    temperature(0, 1050), event(2, { kind: 'wood' }), temperature(5, 1040),
    temperature(12, 1070), event(20, { kind: 'finish' }), temperature(22, 1080),
  ])
  assert.equal(forecast(firing, [], at(12)).status, 'ready')
  const finished = forecast(firing, [], at(22))
  assert.deepEqual(finished.points, [])
  assert.deepEqual(finished.targets, [])
  assert.equal(finished.stallMinutes, undefined)
  const snapshot = { source: '本机', issuedAt: at(12), anchorAt: at(12), points: [{ minutes: 10, low: 1070, high: 1090 }] }
  assert.equal(verifyForecasts([snapshot], firing.entries, at(22)).count, 0)
})

test('cone result, finish and voltage confirmation survive backup, sync parsing and CSV', async () => {
  const firing = base('4-5-6-3', [
    event(2, { kind: 'fan', mode: 'voltage', value: 130 }),
    event(3, { kind: 'fan', mode: 'voltage', value: 130, confirmed: true }),
    event(9, { kind: 'cone', value: '倒了' }), event(10, { kind: 'finish' }),
  ])
  assert.deepEqual(readBackup(await backupFile([firing]).text()), [firing])
  assert.deepEqual(parseSync({ firings: [firing] }), [firing])
  const withLegacy = base('4-5-6-4', [event(1, { kind: 'fan', value: 4 })])
  assert.deepEqual(readBackup(await backupFile([withLegacy]).text()), [withLegacy])
  const csv = (await csvFile(firing).text()).split('\r\n')
  assert.match(csv[0], /窑门,火照结果$/)
  assert.match(csv[2], /"确认风机电压","","130"/)
  assert.match(csv[3], /"看火照".*,"倒了"$/)
  assert.match(csv[4], /"驻火"/)
})
