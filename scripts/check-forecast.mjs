import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { forecast } = await vite.ssrLoadModule('/src/lib/forecast.ts')
const { curveSummary, curveTick, drawCurve } = await vite.ssrLoadModule('/src/lib/curve.ts')
const { backupFile, readBackup } = await vite.ssrLoadModule('/src/lib/backup.ts')
const { appendForecastSnapshot, forecastSnapshot, verifyForecasts } =
  await vite.ssrLoadModule('/src/lib/forecastVerification.ts')
const { onRequestPost } = await vite.ssrLoadModule('/functions/api/forecast.ts')

const minute = 60_000
const now = Date.UTC(2026, 0, 2, 10)
const entry = (age, action) => ({ id: String(age), at: now - age * minute, ...action })
const reading = (age, value) => entry(age, { kind: 'temperature', value })
const voltage = (age, value) => entry(age, { kind: 'fan', mode: 'voltage', value })
const measure = entries => forecast({ id: 'firing', started: now - 20 * minute, entries }, [], now)
const rising = [reading(20, 1040), reading(12, 1060), reading(4, 1080)]

test('steady rise projects increasing temperatures; freshly added wood dips and widens the band', () => {
  const baseline = measure(rising)
  assert.equal(baseline.status, 'ready')
  assert.deepEqual(baseline.points.map(p => p.minutes), [10, 15, 30])
  assert.ok(baseline.points.every((p, i) => p.value > (baseline.points[i - 1]?.value ?? baseline.current)))
  const wood = measure([...rising, entry(0, { kind: 'wood' })])
  assert.equal(wood.unsettledReason, '刚添柴')
  assert.ok(wood.points[0].value < baseline.points[0].value)
  assert.ok(wood.points[0].high - wood.points[0].low > baseline.points[0].high - baseline.points[0].low)
  assert.ok(wood.peakTemperature >= wood.points[2].value)
})

test('closing the door dips and recovers; leaving it ajar only widens the band', () => {
  const baseline = measure(rising)
  const closed = measure([...rising, entry(0, { kind: 'door', value: '关闭' })])
  const ajar = measure([...rising, entry(0, { kind: 'door', value: '留缝' })])
  assert.equal(closed.unsettledReason, '刚关窑门')
  assert.equal(ajar.unsettledReason, '窑门刚留缝')
  assert.ok(closed.points[0].value < baseline.points[0].value)
  assert.ok(baseline.points[2].value - closed.points[2].value < baseline.points[0].value - closed.points[0].value)
  assert.deepEqual(ajar.points.map(p => p.value), baseline.points.map(p => p.value))
  assert.ok(ajar.points[0].high - ajar.points[0].low > baseline.points[0].high - baseline.points[0].low)
})

test('post-stoke measurements anchor the curve and the wood burns out', () => {
  const result = measure([reading(26, 880), reading(16, 900), reading(6, 920),
    entry(5, { kind: 'wood' }), reading(0, 907)])
  assert.equal(result.current, 907)
  assert.ok(result.points[1].value > result.current)
  assert.ok(result.peakTemperature >= result.points[2].value)
  assert.ok(result.stallMinutes > 0)
})

test('the 1000°C transition is continuous', () => {
  const result = temperature => measure([reading(10, temperature), entry(10, { kind: 'wood' })])
  const early = result(999)
  const late = result(1000)
  assert.ok(Math.abs(late.current - early.current) <= 2)
  assert.ok(Math.abs(late.peakTemperature - early.peakTemperature) <= 2)
})

test('higher fan voltage lifts the projected temperature and switching off lowers it', () => {
  const baseline = measure(rising)
  assert.ok(measure([...rising, voltage(0, 200)]).points[1].value > baseline.points[1].value)
  assert.ok(measure([...rising.slice(0, 2), voltage(8, 200), rising[2], voltage(0, 0)])
    .points[1].value < baseline.points[1].value)
})

test('missing, single, future and old readings keep a valid forecast state and anchor', () => {
  assert.equal(measure([]).status, 'need-temperature')
  assert.equal(measure([reading(0, 1000)]).status, 'need-second-reading')
  assert.deepEqual(measure([...rising, reading(-60, 1900)]), measure(rising))
  const old = measure([reading(83, 1000), reading(72, 1030), entry(70, { kind: 'wood' })])
  assert.equal(old.status, 'ready')
  assert.equal(old.stale, true)
  assert.equal(old.anchorAt, now - 70 * minute)
  assert.equal(old.unsettledReason, '刚添柴')
})

test('ignition sets chart zero before the first temperature and also aligns the comparison', () => {
  const markers = []
  const comparisonReadings = []
  const context = chartContext({
    translate(x) { markers.push(x) },
    arc(x, _y, radius) { if (radius === 3) comparisonReadings.push(x) },
  })
  const firing = {
    started: now - 10 * minute,
    entries: [entry(40, { kind: 'ignition' }), reading(2, 500), reading(0, 510)],
  }
  const other = {
    started: now - 90 * minute,
    entries: [entry(80, { kind: 'ignition' }), reading(42, 505)],
  }
  const firstReading = drawCurve(context, 430, 282, { ...firing, entries: firing.entries.slice(0, 2) }, other)
  assert.equal(firstReading.x, 406)
  assert.deepEqual(markers, [46])
  assert.deepEqual(comparisonReadings, [firstReading.x])

  markers.length = 0
  comparisonReadings.length = 0
  drawCurve(context, 430, 282, firing, other)
  assert.deepEqual(markers, [46])
  assert.deepEqual(comparisonReadings, [46 + 360 * 38 / 40])
})

test('chart without ignition starts at creation or the first entry, whichever is earlier', () => {
  const context = chartContext()
  const entries = [reading(2, 500), reading(0, 510)]
  const firstOnly = entries.slice(0, 1)
  const comparison = { started: now - 4 * minute, entries }
  const earlierCreation = drawCurve(context, 430, 282, { started: now - 4 * minute, entries: firstOnly }, comparison)
  const earlierReading = drawCurve(context, 430, 282, { started: now, entries: firstOnly }, comparison)
  assert.equal(earlierCreation.x, 226)
  assert.equal(earlierReading.x, 46)
})

test('readings logged before ignition appear to the left of zero', () => {
  const markers = []
  const ticks = []
  const context = chartContext({
    translate(x) { markers.push(x) },
    fillText(label, x) { ticks.push({ label, x }) },
  })
  const tip = drawCurve(context, 430, 282, {
    started: now - 3 * minute,
    entries: [reading(2, 500), entry(0, { kind: 'ignition' })],
  })
  const zero = ticks.find(tick => tick.label === '00:00')
  assert.equal(markers[0], zero.x)
  assert.ok(tip.x < zero.x)
  assert.ok(ticks.some(tick => tick.label.startsWith('−')))
})

test('the clock row shows local times, midnight rollover and the primary timeline in overlays', () => {
  const start = new Date(2026, 0, 2, 23, 30).getTime()
  const after = start + 90 * minute
  assert.deepEqual(curveTick(start, 0, false), { clock: '23:30', elapsed: '00:00' })
  assert.deepEqual(curveTick(start, 90 * minute, false), { clock: '次日 01:00', elapsed: '01:30' })
  const labels = []
  const firing = { started: start, entries: [
    { kind: 'ignition', at: start }, { kind: 'temperature', value: 600, at: after },
  ] }
  const other = { started: start - 60 * minute, entries: [] }
  drawCurve(chartContext({ fillText(text) { labels.push(text) } }), 340, 280, firing, other)
  assert.ok(labels.includes('次日 00:00'))
  assert.ok(labels.includes('01:30'))
  assert.ok(!labels.includes('22:30'))
  assert.equal(curveSummary(firing, after, true), '23:30 点火 → 现在 次日 01:00，已烧 1 小时 30 分钟')
  assert.equal(curveSummary(firing, after), '23:30 点火 → 末次记录 次日 01:00，已烧 1 小时 30 分钟')
})

const forecastRanges = () => [10, 15, 30].map(minutes => ({ minutes, low: 910, high: 930 }))

test('forecast snapshots retain their published ranges and sources in backups', async () => {
  const points = forecastRanges()
  const local = forecastSnapshot('本机', now, now, points)
  points[0].low = 500
  assert.equal(local.points[0].low, 910)
  const synced = forecastSnapshot('Gemini', now + 20, now, forecastRanges())
  const agnes = forecastSnapshot('Agnes', now + 30, now, forecastRanges())
  const snapshots = [local, synced]
  assert.equal(appendForecastSnapshot(snapshots, local), snapshots)
  const firing = {
    id: '1-2-3-4', name: '校验', date: '2026-01-02', started: now, entries: [],
    forecastSnapshots: appendForecastSnapshot(snapshots, agnes),
  }
  const [restored] = readBackup(await backupFile([firing]).text())
  assert.deepEqual(restored, firing)
  agnes.points[0].minutes = 5
  assert.throws(() => readBackup(JSON.stringify({ format: 'kiln-log', version: 1, firings: [firing] })))
})

test('forecast checks choose the nearest measured temperature and score hits, misses and signed bias', () => {
  const snapshot = forecastSnapshot('Agnes', now, now, forecastRanges())
  const entries = [reading(-8, 960), reading(-10.5, 918), reading(-15, 940)]
  const pending = verifyForecasts([snapshot], entries, now + 7 * minute)
  assert.equal(pending.count, 0)
  assert.equal(pending.waitingMinutes, 3)
  const hit = verifyForecasts([snapshot], entries, now + 11 * minute)
  assert.deepEqual([hit.count, hit.hits, hit.averageError, hit.latest.actual], [1, 1, -2, 918])
  const both = verifyForecasts([snapshot], entries, now + 34 * minute)
  assert.deepEqual([both.count, both.hits, both.averageError, both.latest.actual, both.latest.error], [2, 1, 9, 940, 20])
  assert.equal(both.waitingMinutes, undefined)
})

test('forecast checks skip readings outside three minutes and estimates issued after the target', () => {
  const snapshot = forecastSnapshot('本机', now, now, forecastRanges())
  const missing = verifyForecasts([snapshot], [reading(-6.9, 918), reading(-18.1, 920)], now + 40 * minute)
  assert.equal(missing.count, 0)
  const edge = verifyForecasts([snapshot], [reading(-7, 910)], now + 12 * minute)
  assert.deepEqual([edge.count, edge.hits, edge.latest.error], [1, 1, -10])
  const retrospective = forecastSnapshot('Agnes', now + 35 * minute, now, forecastRanges())
  assert.equal(verifyForecasts([retrospective], [reading(-30, 920)], now + 40 * minute).count, 0)
})

function chartContext(methods = {}) {
  return new Proxy({
    ...methods,
    createRadialGradient: () => ({ addColorStop() {} }),
  }, {
    get: (target, name) => target[name] ?? (() => {}),
  })
}

test('ignition does not offset temperatures or hide a recent operation', () => {
  const ignition = entry(0, { kind: 'ignition' })
  assert.deepEqual(measure([...rising, ignition]), measure(rising))
  const wood = [...rising, entry(1, { kind: 'wood' })]
  assert.deepEqual(measure([...wood, ignition]), measure(wood))
})

test('backups round-trip ignition and both door actions alongside legacy fan levels', async () => {
  const firing = {
    id: '1-2-3-4', name: '试烧', date: '2026-01-02', started: now - 30 * minute,
    entries: [
      { ...entry(38, { kind: 'ignition' }), id: '1-1-1-4' },
      { ...entry(15, { kind: 'door', value: '留缝' }), id: '1-1-1-1' },
      { ...entry(10, { kind: 'fan', value: 3 }), id: '1-1-1-2' },
      { ...entry(5, { kind: 'door', value: '关闭' }), id: '1-1-1-3' },
    ],
  }
  assert.deepEqual(readBackup(await backupFile([firing]).text()), [firing])
})

const origin = 'https://kiln.example'
const valid = { entries: [{ kind: 'temperature', value: 1995, minutesAgo: 0 }] }
const configured = { AGNES_API_KEY: 'test-placeholder' }

function post(data, { headers = {}, env = configured } = {}) {
  return onRequestPost({
    env,
    request: new Request(origin + '/api/forecast', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', ...headers },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    }),
  })
}

test('Pages Function rejects invalid origins, types, ranges, shapes and oversized UTF-8 bodies', async () => {
  assert.equal((await post(valid, { headers: { origin: 'http://kiln.example' } })).status, 403)
  const missingOrigin = new Request(origin + '/api/forecast', { method: 'POST', body: '{}' })
  assert.equal((await onRequestPost({ request: missingOrigin, env: configured })).status, 403)
  assert.equal((await post(valid, { headers: { 'content-type': 'text/plain' } })).status, 415)
  assert.equal((await post(valid, { env: {} })).status, 503)
  assert.equal((await post('{')).status, 400)
  assert.equal((await post({ ...valid, padding: '窑'.repeat(11_000) })).status, 413)
  for (const entries of [
    [], [{ kind: 'temperature', value: 2001, minutesAgo: 0 }],
    [...valid.entries, { kind: 'fan', value: 220, fanMode: 'legacy', minutesAgo: 0 }],
    [...valid.entries, { kind: 'fan', value: 0, fanMode: 'voltage', minutesAgo: -1 }],
    [...valid.entries, { kind: 'fan', value: 0, fanMode: 'legacy', confirmed: true, minutesAgo: 0 }],
    [...valid.entries, { kind: 'cone', value: '未知', minutesAgo: 0 }],
    [...valid.entries, { kind: 'finish', value: 0, minutesAgo: 0 }],
    [...valid.entries, { kind: 'door', value: 'open', minutesAgo: 0 }],
    [...valid.entries, { kind: 'damper', value: 'open', minutesAgo: 0 }],
    [...valid.entries, { kind: 'wood', minutesAgo: 1 }],
    [{ kind: 'ignition', value: 0, minutesAgo: 38 }, ...valid.entries],
  ]) assert.equal((await post({ entries })).status, 400)
  assert.equal((await post({ ...valid, local: { current: 1100, points: 'free text' } })).status, 400)
})

test('Pages Function returns only commentary and handles malformed output and upstream failures', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://apihub.agnes-ai.com/v1/chat/completions')
    const request = JSON.parse(init.body)
    assert.equal(request.model, 'agnes-3.0-flash')
    assert.ok(request.messages.some(message => message.content.includes('基准前 38 分钟 点火')))
    assert.ok(request.messages.some(message => message.content.includes('1020°C 还原合闸板，风机调至 200V')))
    assert.ok(request.messages[0].content.includes('确认风机电压 130V'))
    assert.ok(request.messages[0].content.includes('看火照倒了'))
    assert.ok(request.messages[0].content.includes('基准时刻 驻火'))
    const content = JSON.stringify({ advice: '看火照', possibleMissing: 'wood', eta1220: 2 })
    return Response.json({ choices: [{ message: { content } }] })
  })
  const response = await post({ entries: [
    { kind: 'ignition', minutesAgo: 38 },
    ...valid.entries,
    { kind: 'door', value: '关闭', minutesAgo: 0 },
    { kind: 'fan', value: 130, fanMode: 'voltage', confirmed: true, minutesAgo: 0 },
    { kind: 'cone', value: '倒了', minutesAgo: 0 },
    { kind: 'finish', minutesAgo: 0 },
  ] })
  assert.equal(response.status, 200)
  const data = await response.json()
  assert.deepEqual(data, { advice: '看火照', possibleMissing: 'wood', model: 'agnes-3.0-flash', provider: 'agnes' })
  upstream.mock.mockImplementation(async () => Response.json({ choices: [{ message: {
    content: JSON.stringify({ advice: '会到 1200°C', possibleMissing: null }),
  } }] }))
  assert.deepEqual(await (await post(valid)).json(), { error: 'ai-bad-output' })
  upstream.mock.mockImplementation(async () => Response.json({ choices: [] }))
  assert.deepEqual(await (await post(valid)).json(), { error: 'ai-bad-output' })
  upstream.mock.mockImplementation(async () => new Response(null, { status: 429 }))
  assert.equal((await post(valid)).status, 502)
  upstream.mock.mockImplementation(async () => { throw new TypeError('network error') })
  assert.deepEqual(await (await post(valid)).json(), { error: 'ai-unreachable' })
})

test('Pages Function times out while reading the upstream body', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signalForBody
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => ({
    ok: true,
    json() {
      signalForBody = signal
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    },
  }))
  const pending = post(valid)
  for (const duration of [4000, 1000, 4000]) {
    // The retry delay and the second timeout are scheduled in separate turns.
    for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve))
    assert.ok(signalForBody)
    t.mock.timers.tick(duration)
  }
  const response = await pending
  assert.equal(response.status, 504)
  assert.deepEqual(await response.json(), { error: 'ai-timeout' })
})
