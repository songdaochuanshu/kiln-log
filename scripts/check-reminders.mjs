import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { nextTemperatureNode, stokeReminder, temperatureReminders } = await vite.ssrLoadModule('/src/lib/reminders.ts')
const { backupFile, readBackup } = await vite.ssrLoadModule('/src/lib/backup.ts')
const { lastWoodTime, timelineEntries } = await vite.ssrLoadModule('/src/lib/firing.ts')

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

test('a live flat or falling reading compares against the latest reading in the window', () => {
  const log = firing([reading(2, 860), reading(1, 872), reading(0.5, 869)])
  assert.deepEqual(stokeReminder(log, reading(0, 871), 'live'),
    { temperature: 871, previousTemperature: 872, comparisonMs: 60_000 })
  assert.ok(stokeReminder(log, reading(0, 872), 'live'))
  assert.equal(stokeReminder(log, reading(0, 873), 'live'), undefined)
})

test('the comparison window includes 45 seconds and 3 minutes and ignores readings outside it', () => {
  assert.ok(stokeReminder(firing([reading(0.75, 872)]), reading(0, 871), 'live'))
  assert.ok(stokeReminder(firing([reading(3, 872)]), reading(0, 871), 'live'))
  assert.equal(stokeReminder(firing([reading(3.01, 872), reading(0.74, 872)]), reading(0, 871), 'live'), undefined)
})

test('wood suppresses reminders for ten minutes below 1000°C and five minutes from 1000°C', () => {
  for (const [value, minutes] of [[999, 10], [1000, 5], [1050, 5]]) {
    const recentWood = firing([entry(minutes - 0.01, { kind: 'wood' }), reading(1, value)])
    const settledWood = firing([entry(minutes, { kind: 'wood' }), reading(1, value)])
    assert.equal(stokeReminder(recentWood, reading(0, value), 'live'), undefined)
    assert.ok(stokeReminder(settledWood, reading(0, value), 'live'))
    assert.equal(stokeReminder(settledWood, reading(0, value + 1), 'live'), undefined)
  }
})

test('a closed door, fan and damper changes have the same quiet windows in late fire', () => {
  for (const [action, minutes] of [
    [{ kind: 'door', value: '关闭' }, 10],
    [{ kind: 'fan', mode: 'voltage', value: 120 }, 5],
    [{ kind: 'damper', value: '开' }, 5],
  ]) {
    assert.equal(stokeReminder(firing([entry(minutes - 0.01, action), reading(1, 1051)]), reading(0, 1050), 'live'), undefined)
    assert.ok(stokeReminder(firing([entry(minutes, action), reading(1, 1051)]), reading(0, 1050), 'live'))
  }
  assert.ok(stokeReminder(firing([reading(1, 872), entry(0.5, { kind: 'door', value: '留缝' }),
    entry(-1, { kind: 'wood' })]), reading(0, 871), 'live'))
})

test('stoke reminders stop at 1220°C and stay off after a dip', () => {
  assert.ok(stokeReminder(firing([reading(1, 1219)]), reading(0, 1219), 'live'))
  for (const value of [1220, 1221]) {
    assert.equal(stokeReminder(firing([]), reading(0, value), 'live'), undefined)
    assert.equal(stokeReminder(firing([reading(5, value), reading(1, 1219)]), reading(0, 1218), 'live'), undefined)
  }
})

test('the per-firing stoke cooldown survives backup and expires after five minutes', async () => {
  const log = { ...firing([reading(1, 872)], []), stokeRemindedAt: now - 4 * 60_000 }
  const [restored] = readBackup(await backupFile([log]).text())
  assert.deepEqual(restored, log)
  assert.equal(stokeReminder(restored, reading(0, 871), 'live'), undefined)
  assert.ok(stokeReminder(restored, reading(-1, 871), 'live'))
  assert.ok(stokeReminder(firing(log.entries), reading(0, 871), 'live'))
})

test('backfilled readings never trigger a stoke reminder', () => {
  assert.equal(stokeReminder(firing([reading(2, 872)]), reading(1, 871), 'backfill'), undefined)
})

test('last wood time uses the latest wood at or before now and counts full elapsed minutes', () => {
  const wood = entry(6, { kind: 'wood' })
  const entries = [entry(12, { kind: 'wood' }), wood, reading(1, 872), entry(-1, { kind: 'wood' })]
  assert.deepEqual(lastWoodTime(entries, now), { at: wood.at, minutesAgo: 6 })
  assert.deepEqual(lastWoodTime(entries, now + 60_000), { at: now + 60_000, minutesAgo: 0 })
  assert.deepEqual(lastWoodTime([wood], wood.at + 59_999), { at: wood.at, minutesAgo: 0 })
  assert.equal(lastWoodTime([reading(1, 872)], now), undefined)
})

test('the timeline filter keeps all kinds of operations in order and hides temperatures', () => {
  const operations = [
    entry(7, { kind: 'ignition' }), entry(6, { kind: 'wood' }),
    entry(4, { kind: 'fan', value: 2 }), entry(3, { kind: 'door', value: '关闭' }),
    entry(2, { kind: 'damper', value: '开' }),
  ]
  const entries = [...operations.slice(0, 2), reading(5, 872), ...operations.slice(2), reading(1, 872)]
  assert.deepEqual(timelineEntries(entries, false), entries)
  assert.deepEqual(timelineEntries(entries, true), operations)
  assert.deepEqual(timelineEntries([reading(1, 872)], true), [])
})
