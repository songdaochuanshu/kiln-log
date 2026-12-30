import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { forecast } = await vite.ssrLoadModule('/src/lib/forecast.ts')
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

test('backups round-trip both door actions alongside legacy fan levels', async () => {
  const firing = {
    id: '1-2-3-4', name: '试烧', date: '2026-01-02', started: now - 30 * minute,
    entries: [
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
  ]) assert.equal((await post({ entries })).status, 400)
  assert.equal((await post({ ...valid, local: { current: 1100, points: 'free text' } })).status, 400)
})

test('Pages Function clamps Agnes output and handles malformed output and upstream failures', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://apihub.agnes-ai.com/v1/chat/completions')
    assert.equal(JSON.parse(init.body).model, 'agnes-3.0-flash')
    const content = JSON.stringify({
      points: [10, 15, 30].map(minutes => ({ minutes, low: 2010, high: 3000 })),
      eta1220: -5, eta1240: 0, advice: '看火照', confidence: '高',
    })
    return Response.json({ choices: [{ message: { content } }] })
  })
  const response = await post({ entries: [...valid.entries, { kind: 'door', value: '关闭', minutesAgo: 0 }] })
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
  t.mock.timers.tick(25000)
  const response = await pending
  assert.equal(response.status, 504)
  assert.deepEqual(await response.json(), { error: 'ai-timeout' })
})
