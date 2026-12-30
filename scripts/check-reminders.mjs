import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { nextTemperatureNode, temperatureReminders } = await vite.ssrLoadModule('/src/lib/reminders.ts')
const { backupFile, readBackup } = await vite.ssrLoadModule('/src/lib/backup.ts')

const now = Date.UTC(2026, 0, 2, 18)
const entry = (age, action) => ({ ...action, id: '1-2-3-' + age, at: now - age * 60_000 })
const reading = (age, value) => entry(age, { kind: 'temperature', value })
const firing = (entries, remindedNodes) => ({
  id: '1-2-3-4', name: '试烧', date: '2026-01-02', started: now - 60 * 60_000, entries, remindedNodes,
})

test('only a live reading crossing from below fires, including every applicable crossed node', () => {
  assert.deepEqual(temperatureReminders(firing([]), reading(0, 500), 'live'), [])
  assert.deepEqual(temperatureReminders(firing([reading(5, 500)]), reading(0, 510), 'live'), [])
  assert.deepEqual(temperatureReminders(firing([reading(5, 499)]), reading(0, 499), 'live'), [])
  assert.deepEqual(temperatureReminders(firing([reading(5, 499)]), reading(0, 500), 'live'),
    [{ temperature: 500, actions: ['关窑门（留缝排湿后）'] }])
  assert.deepEqual(temperatureReminders(firing([reading(5, 490)]), reading(0, 876), 'live')
    .map(node => node.temperature), [500, 650, 670, 876])
  assert.deepEqual(temperatureReminders(firing([reading(5, 1200)]), reading(0, 1240), 'live'), [
    { temperature: 1220, actions: ['釉开始成熟，勤看火照'] },
    { temperature: 1240, actions: ['驻火', '打开闸板', '停火以火照为准'] },
  ])
})

test('a crossing in a backfilled reading has no reminder', () => {
  assert.deepEqual(temperatureReminders(firing([reading(20, 870)]), reading(10, 876), 'backfill'), [])
})

test('reminded nodes survive a backup round trip and never reappear on another crossing', async () => {
  const cooling = firing([reading(10, 876), reading(5, 870)], [876])
  const [restored] = readBackup(await backupFile([cooling]).text())
  assert.deepEqual(restored, cooling)
  assert.deepEqual(temperatureReminders(restored, reading(0, 876), 'live'), [])
})

test('recorded actions suppress just their part of a node, using actual voltages and past entries', () => {
  const operated = firing([
    reading(12, 490),
    entry(10, { kind: 'door', value: '关闭' }),
    entry(9, { kind: 'door', value: '留缝' }),
    entry(8, { kind: 'damper', value: '关' }),
    entry(7, { kind: 'fan', mode: 'voltage', value: 130 }),
  ])
  assert.deepEqual(temperatureReminders(operated, reading(0, 1000), 'live'),
    [{ temperature: 1000, actions: ['风机推到 200V'] }])
  operated.entries.push(entry(1, { kind: 'fan', mode: 'voltage', value: 200 }))
  assert.deepEqual(temperatureReminders(operated, reading(0, 1000), 'live'), [])

  const noVoltage = firing([
    reading(12, 640),
    entry(5, { kind: 'fan', value: 5 }),
    entry(-5, { kind: 'fan', mode: 'voltage', value: 220 }),
  ])
  assert.equal(temperatureReminders(noVoltage, reading(0, 650), 'live')[0].temperature, 650)

  const damperAlreadyOpen = firing([reading(12, 1230), entry(5, { kind: 'damper', value: '开' })])
  assert.deepEqual(temperatureReminders(damperAlreadyOpen, reading(0, 1240), 'live')[0].actions,
    ['驻火', '停火以火照为准'])
})

test('the preview picks the next applicable node and uses only a positive local rate for ETA', () => {
  const log = firing([reading(10, 826)])
  const estimate = { anchorAt: now, current: 826, ratePer10: 20 }
  assert.deepEqual(nextTemperatureNode(log, estimate),
    { temperature: 876, actions: ['再合闸板（第二次）'], minutes: 25 })
  assert.equal(nextTemperatureNode(log, { ...estimate, ratePer10: 0 }).minutes, undefined)
  assert.equal(nextTemperatureNode(log, { ...estimate, ratePer10: -20 }).minutes, undefined)
  assert.equal(nextTemperatureNode(log, { ...estimate, current: 890 }).minutes, 0)
  log.entries.push(entry(2, { kind: 'damper', value: '关' }))
  assert.deepEqual(nextTemperatureNode(log, estimate),
    { temperature: 1000, actions: ['风机推到 200V'], minutes: 87 })
  assert.equal(nextTemperatureNode(firing([reading(5, 1240)]), estimate), undefined)
})
