import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { resolve } from 'node:path'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { forecast } = await vite.ssrLoadModule('/src/lib/forecast.ts')
const baseline = process.env.KILN_BASELINE_ROOT
  ? await createServer({ root: resolve(process.env.KILN_BASELINE_ROOT), configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
  : undefined
if (baseline) after(() => baseline.close())
const oldForecast = baseline && (await baseline.ssrLoadModule('/src/lib/forecast.ts')).forecast

const minute = 60_000
const start = Date.UTC(2026, 0, 2, 23, 10)
const at = minutes => start + minutes * minute
const temperature = (minutes, value) => ({ id: 'temp-' + minutes, kind: 'temperature', at: at(minutes), value })
const wood = minutes => ({ id: 'wood-' + minutes, kind: 'wood', at: at(minutes) })
const firing = (entries, id = 'tonight') => ({ id, started: at(0), entries })
// The exact trough time was unavailable. Keep it strictly between stoke and rebound.
const evening = trough => [temperature(0, 1079), wood(0), temperature(trough, 1054), temperature(8, 1059), temperature(22, 1124)]

test('replay anchors at 1124 and picks up the measured rebound across plausible trough times', () => {
  for (const trough of [3, 5, 7]) {
    const entries = evening(trough)
    const outcome = forecast(firing(entries), [], at(22))
    assert.equal(outcome.current, 1124)
    assert.ok(outcome.ratePer10 > 35 && outcome.ratePer10 < 50)
    assert.equal(outcome.points[0].minutes, 10)
    assert.ok(outcome.points[0].value > outcome.current)
    assert.ok(outcome.points[0].low <= outcome.points[0].value && outcome.points[0].value <= outcome.points[0].high)
    assert.ok(outcome.points[2].value < outcome.peakTemperature)
    assert.ok(outcome.stallMinutes <= Math.ceil(outcome.peakMinutes))
    assert.equal(outcome.targets.find(target => target.value === 1220).minutes, null)
    const preRebound = forecast(firing(entries.slice(0, 3)), [], at(trough))
    assert.ok(preRebound.stallMinutes === undefined || preRebound.stallMinutes > 0)

    if (oldForecast && trough === 5) {
      const checkpoints = [[2, 8, 1059], [4, 22, 1124]]
      const results = checkpoints.map(([count, time, actual]) => {
        const prefix = firing(entries.slice(0, count))
        const old = oldForecast(prefix, [], at(time))
        const next = forecast(prefix, [], at(time))
        return { time, actual, old: old.status === 'ready' ? old.current : null, new: next.current }
      })
      console.log(JSON.stringify({ results, oldAfterRebound: oldForecast(firing(entries), [], at(22)),
        newAfterRebound: outcome }))
    }
  }
})

test('complete historical cycles change the fit and later records cannot leak into the replay', () => {
  const entries = evening(5)
  const history = firing([
    wood(-90), temperature(-90, 1060), temperature(-85, 1030), temperature(-80, 1040),
    temperature(-70, 1095), temperature(-60, 1140), temperature(-52, 1143), wood(-52),
  ], 'history')
  const cold = forecast(firing(entries), [], at(22))
  const fitted = forecast(firing(entries), [history], at(22))
  assert.equal(fitted.historySegments, 1)
  assert.notEqual(fitted.peakTemperature, cold.peakTemperature)
  assert.deepEqual(forecast(firing([...entries, temperature(25, 1210), wood(29)]), [history], at(22)), fitted)
})

test('with only a baseline and stoke the curve dips without an immediate stoke recommendation', () => {
  const entries = evening(5).slice(0, 2)
  assert.ok(forecast(firing(entries), [], at(3)).current < 1079)
  assert.ok(forecast(firing(entries), [], at(3)).stallMinutes > 0)
})
