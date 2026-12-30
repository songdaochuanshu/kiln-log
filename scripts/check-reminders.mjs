import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { missedWoodBackfill, missedWoodReminder, nextTemperatureNode, stokeReminder, temperatureReminders } =
  await vite.ssrLoadModule('/src/lib/reminders.ts')
const { backupFile, readBackup } = await vite.ssrLoadModule('/src/lib/backup.ts')
const { expandedTimelineRows, lastWoodTime, timelineEntries, timelineRows } = await vite.ssrLoadModule('/src/lib/firing.ts')
const { nextWoodTiming, woodCycles } = await vite.ssrLoadModule('/src/lib/woodCycles.ts')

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

test('consecutive temperatures fold and expand in place without folding operations', () => {
  const wood = entry(4, { kind: 'wood' }), fan = entry(1, { kind: 'fan', value: 2 })
  const entries = [reading(6, 900), reading(5, 895), wood, reading(3, 910), reading(2, 912), fan, reading(0, 913)]
  const groups = timelineRows(entries, true)
  assert.equal(groups.length, 5)
  assert.deepEqual(groups.filter(row => row.entry).map(row => row.entry), [entries[6], fan, wood])
  assert.deepEqual(groups.filter(row => row.readings).map(row => row.readings), [entries.slice(3, 5), entries.slice(0, 2)])
  const opened = expandedTimelineRows(groups, new Set([groups[2].id]))
  assert.deepEqual(opened.slice(3, 5).map(row => row.entry), [entries[4], entries[3]])
  assert.deepEqual(expandedTimelineRows(groups, new Set()), groups)
  assert.deepEqual(timelineRows(entries, false).map(row => row.entry), entries.slice().reverse())
})

test('the next wood time combines the last wood timestamp and the predicted duration', () => {
  const start = new Date(2026, 0, 2, 23, 56).getTime()
  const target = new Date(2026, 0, 3, 0, 8).getTime()
  assert.deepEqual(nextWoodTiming(start, 12, start + 4 * 60_000), { nextWoodAt: target, minutesUntilWood: 8 })
  assert.deepEqual(nextWoodTiming(start, 12, target + 30_000), { nextWoodAt: target, minutesUntilWood: 0 })
})

test('a live rebound after a recent drop asks at the first low and uses the last peak as the onset', () => {
  const log = firing([reading(5, 903), reading(4, 903), reading(3, 900), reading(2, 895), reading(1, 895)])
  const rebound = reading(0, 896)
  assert.deepEqual(missedWoodReminder(log, rebound, 'live'), {
    startAt: now - 4 * 60_000, lowAt: now - 2 * 60_000, lowTemperature: 895, detectedAt: now,
  })
  assert.equal(missedWoodReminder(log, rebound, 'backfill'), undefined)
  assert.equal(missedWoodReminder(log, reading(0, 895), 'live'), undefined)
  assert.equal(missedWoodReminder(firing([reading(5.1, 904), reading(2, 895)]), rebound, 'live'), undefined)
  assert.equal(missedWoodReminder(firing([reading(2, 902), reading(1, 895)]), rebound, 'live'), undefined)
  assert.equal(missedWoodReminder(firing([reading(2, 1000), reading(1, 989)]), reading(0, 990), 'live'), undefined)
  assert.ok(missedWoodReminder(firing([reading(2, 1000), reading(1, 988)]), reading(0, 989), 'live'))
})

test('recorded wood, door closure, fan and damper actions explain a dip', () => {
  for (const action of [
    { kind: 'wood' }, { kind: 'door', value: '关闭' },
    { kind: 'fan', mode: 'voltage', value: 120 }, { kind: 'damper', value: '关' },
  ]) {
    assert.equal(missedWoodReminder(firing([reading(3, 903), entry(2, action), reading(1, 895)]),
      reading(0, 896), 'live'), undefined)
  }
})

test('the persisted asked time prevents a skipped dip from prompting again after reload', async () => {
  const entries = [reading(3, 905), reading(2, 895), reading(1, 895)]
  const log = firing(entries)
  assert.ok(missedWoodReminder(log, reading(0, 896), 'live'))
  // Saving the question precedes the UI, so dismissing it needs no second write.
  const [restored] = readBackup(await backupFile([{ ...log, missedWoodAskedAt: now }]).text())
  assert.equal(missedWoodReminder(restored, reading(0, 896), 'live'), undefined)
  restored.entries.push(reading(0, 896))
  assert.equal(missedWoodReminder(restored, reading(-1, 897), 'live'), undefined)
  restored.entries.push(reading(-1, 904), reading(-2, 895))
  assert.ok(missedWoodReminder(restored, reading(-3, 896), 'live'))
})

test('confirming a missed wood entry uses the onset and skips a duplicate if already recorded', () => {
  const log = firing([reading(3, 903), reading(1, 895)])
  const prompt = missedWoodReminder(log, reading(0, 896), 'live')
  log.missedWoodAskedAt = prompt.detectedAt
  const backfill = missedWoodBackfill(log, prompt, 'wood-id')
  assert.deepEqual(backfill, { kind: 'wood', id: 'wood-id', at: now - 3 * 60_000 })
  assert.notEqual(backfill.at, prompt.lowAt)
  log.entries.push(backfill)
  assert.equal(missedWoodBackfill(log, prompt, 'another-id'), undefined)
})

test('wood cycles use consecutive wood times, net boundary gain, and the recorded trough', () => {
  const wood = age => entry(age, { kind: 'wood' })
  const entries = [
    reading(26, 870), wood(25), reading(24, 862), reading(14, 908), wood(13),
    reading(12, 898), reading(2, 934), wood(1),
  ]
  const first = woodCycles(entries, now - 4 * 60_000)
  assert.deepEqual(first.previous, {
    startAt: wood(25).at, endAt: wood(13).at, startTemperature: 870,
    minutes: 12, gain: 38, lowest: 862, peakAboveEnd: 0,
  })
  const current = woodCycles(entries, now)
  assert.equal(current.previous.startAt, wood(13).at)
  assert.equal(current.previous.gain, 26)
  assert.equal(current.previous.lowest, 898)
  assert.equal(current.prediction.minutesUntilWood, 11)
  assert.equal(current.prediction.peak, 966)
  assert.deepEqual(current.prediction.temperatureAtWood, { low: 960, high: 972 })
  const beforeStart = woodCycles([reading(15, 860), wood(14), reading(13, 880), reading(2, 898), wood(1)], now)
  assert.equal(beforeStart.previous.gain, 38)
  assert.equal(beforeStart.previous.lowest, 880)
})

test('the next wood temperature uses the cycle endpoint and stays separate from its peak', () => {
  const wood = age => entry(age, { kind: 'wood' })
  const entries = [reading(14, 930), wood(13), reading(8, 980), reading(2, 950), wood(1)]
  const { prediction } = woodCycles(entries, now)
  assert.deepEqual(prediction.temperatureAtWood, { low: 965, high: 975 })
  assert.equal(prediction.peak, 1000)
  assert.equal(woodCycles([...entries, reading(0, 1220)], now).prediction, undefined)
  assert.equal(woodCycles([...entries, reading(0, 1220)], now).coneCheck, true)
})

test('cycle predictions need recent boundary readings and history from the same temperature band', () => {
  const wood = age => entry(age, { kind: 'wood' })
  assert.deepEqual(woodCycles([wood(14), reading(1, 900)], now), { enoughWood: false })
  const missing = woodCycles([wood(14), reading(7, 900), wood(1)], now)
  assert.equal(missing.previous, undefined)
  assert.equal(missing.prediction, undefined)
  const differentBand = woodCycles([reading(15, 975), wood(14), reading(2, 1000), wood(1)], now)
  assert.equal(differentBand.previous.gain, 25)
  assert.equal(differentBand.prediction, undefined)
  const farApart = woodCycles([reading(15, 800), wood(14), reading(2, 905), wood(1)], now)
  assert.equal(farApart.prediction, undefined)
})

test('the current trend adjusts the cycle estimate and the late-fire range is narrower', () => {
  const wood = age => entry(age, { kind: 'wood' })
  const early = [reading(15, 920), wood(14), reading(3, 936), wood(2)]
  const late = [reading(15, 1120), wood(14), reading(3, 1136), wood(2)]
  const earlyPrediction = woodCycles(early, now).prediction
  const latePrediction = woodCycles(late, now).prediction
  assert.ok(latePrediction.gainHigh - latePrediction.gainLow < earlyPrediction.gainHigh - earlyPrediction.gainLow)
  const climbing = woodCycles([...late, reading(1.5, 1124), reading(0, 1142)], now).prediction
  assert.ok(climbing.gainHigh > latePrediction.gainHigh)
  assert.ok(climbing.peak >= 1142)
  assert.ok(climbing.nextWoodAt < latePrediction.nextWoodAt)
})
