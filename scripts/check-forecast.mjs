import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { forecast } = await vite.ssrLoadModule('/src/lib/forecast.ts')
const { drawCurve } = await vite.ssrLoadModule('/src/lib/curve.ts')
const { backupFile, readBackup } = await vite.ssrLoadModule('/src/lib/backup.ts')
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
  assert.ok(baseline.points[2].value - wood.points[2].value < baseline.points[0].value - wood.points[0].value)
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

test('wood added from 1000°C dips deeper at first and recovers sooner', () => {
  function woodOffset(temperature, minutesAgo) {
    const readings = [reading(18, temperature - 20), reading(12, temperature)]
    return measure(readings).current - measure([...readings, entry(minutesAgo, { kind: 'wood' })]).current
  }
  assert.ok(woodOffset(1000, 2) > woodOffset(999, 7))
  assert.ok(woodOffset(1000, 10) < woodOffset(999, 10))
  assert.ok(woodOffset(1000, 10) < woodOffset(1000, 2))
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
    [...valid.entries, { kind: 'door', value: 'open', minutesAgo: 0 }],
    [...valid.entries, { kind: 'damper', value: 'open', minutesAgo: 0 }],
    [...valid.entries, { kind: 'wood', minutesAgo: 1 }],
    [{ kind: 'ignition', value: 0, minutesAgo: 38 }, ...valid.entries],
  ]) assert.equal((await post({ entries })).status, 400)
  assert.equal((await post({ ...valid, local: { current: 1100, points: 'free text' } })).status, 400)
})

test('Pages Function clamps Agnes output and handles malformed output and upstream failures', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://apihub.agnes-ai.com/v1/chat/completions')
    const request = JSON.parse(init.body)
    assert.equal(request.model, 'agnes-3.0-flash')
    assert.ok(request.messages.some(message => message.content.includes('基准前 38 分钟 点火')))
    const content = JSON.stringify({
      points: [10, 15, 30].map(minutes => ({ minutes, low: 2010, high: 3000 })),
      eta1220: -5, eta1240: 0, advice: '看火照', confidence: '高',
    })
    return Response.json({ choices: [{ message: { content } }] })
  })
  const response = await post({ entries: [
    { kind: 'ignition', minutesAgo: 38 },
    ...valid.entries,
    { kind: 'door', value: '关闭', minutesAgo: 0 },
  ] })
  assert.equal(response.status, 200)
  const data = await response.json()
  assert.deepEqual(data.points[0], { minutes: 10, low: 1995, high: 2000 })
  assert.equal(data.eta1220, 0)
  assert.equal(data.confidence, '低')
  upstream.mock.mockImplementation(async () => Response.json({ choices: [] }))
  assert.deepEqual(await (await post(valid)).json(), { error: 'ai-bad-output' })
  upstream.mock.mockImplementation(async () => new Response(null, { status: 429 }))
  assert.equal((await post(valid)).status, 502)
  upstream.mock.mockImplementation(async () => { throw new TypeError('network error') })
  assert.deepEqual(await (await post(valid)).json(), { error: 'ai-unreachable' })
})

test('Pages Function times out while reading the upstream body', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let bodyRead
  const readingBody = new Promise(resolve => { bodyRead = resolve })
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => ({
    ok: true,
    json() {
      bodyRead()
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    },
  }))
  const pending = post(valid)
  await readingBody
  t.mock.timers.tick(45_000)
  const response = await pending
  assert.equal(response.status, 504)
  assert.deepEqual(await response.json(), { error: 'ai-timeout' })
})
