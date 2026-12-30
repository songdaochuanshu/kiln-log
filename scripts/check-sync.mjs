import assert from 'node:assert/strict'
import { timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import 'fake-indexeddb/auto'
import { Comment, createRenderer, h, ref } from 'vue'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } })
after(() => vite.close())
const { onRequestPost } = await vite.ssrLoadModule('/functions/api/sync.ts')
const { useSync } = await vite.ssrLoadModule('/src/useSync.ts')
const storage = await vite.ssrLoadModule('/src/lib/storage.ts')

// Mock the Workers extension with the equivalent Node native primitive.
Object.defineProperty(crypto.subtle, 'timingSafeEqual', {
  value: (a, b) => timingSafeEqual(new Uint8Array(a), new Uint8Array(b)),
})

const origin = 'https://kiln.test'
const token = 'local-test-token'
const now = Date.UTC(2026, 0, 2, 10)
const firing = (id, extra = {}) => ({
  id, name: '试烧', date: '2026-01-02', started: now, updatedAt: now, entries: [], ...extra,
})

function mockD1(t) {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  return {
    prepare(query) {
      const statement = sql.prepare(query)
      let params = []
      return {
        bind(...values) {
          params = values
          return this
        },
        run: async () => statement.run(...params),
        all: () => ({ results: statement.all(...params) }),
      }
    },
    async batch(statements) {
      sql.exec('BEGIN')
      try {
        const results = statements.map(statement => statement.all())
        sql.exec('COMMIT')
        return results
      } catch (error) {
        sql.exec('ROLLBACK')
        throw error
      }
    },
  }
}

function post(DB, firings, options = {}) {
  const request = new Request(origin + '/api/sync', {
    method: 'POST',
    body: JSON.stringify({ firings }),
    ...options,
    headers: {
      origin,
      'content-type': 'application/json',
      authorization: 'Bearer ' + token,
      ...options.headers,
    },
  })
  return onRequestPost({ request, env: { DB, SYNC_TOKEN: token } })
}

async function exchange(DB, rows) {
  const response = await post(DB, rows)
  assert.equal(response.status, 200)
  return (await response.json()).firings
}

test('first upload stores every firing, an empty device pulls without erasing the cloud, and separate edits merge', async t => {
  const db = mockD1(t)
  const a = firing('1-1-1-1', {
    entries: [{ id: '1-1-1-3', at: now, kind: 'ignition' }],
    remindedNodes: [500],
  })
  const b = firing('1-1-1-2', { name: '第二窑' })
  assert.deepEqual(await exchange(db, [a, b]), [a, b])
  assert.deepEqual(await exchange(db, []), [a, b])

  const newerA = { ...a, updatedAt: now + 10, remindedNodes: [500, 650] }
  const newerB = { ...b, updatedAt: now + 15, entries: [{ id: '1-1-1-4', at: now, kind: 'wood' }] }
  await exchange(db, [newerA, b])
  assert.deepEqual(await exchange(db, [a, newerB]), [newerA, newerB])
  assert.deepEqual(await exchange(db, [a, b]), [newerA, newerB])
})

test('a deletion survives a stale copy and an offline edit of that copy', async t => {
  const db = mockD1(t)
  const row = firing('1-1-1-1')
  const deleted = { id: row.id, updatedAt: now + 1, deleted: true }
  await exchange(db, [row])
  assert.deepEqual(await exchange(db, [deleted]), [deleted])
  assert.deepEqual(await exchange(db, [{ ...row, updatedAt: now + 2 }]), [deleted])
  assert.deepEqual(await exchange(db, []), [deleted])
})

test('comparison data follows the winning entry revision through sync', async t => {
  const db = mockD1(t)
  const reading = { id: '1-2-3-4', at: now, kind: 'temperature', value: 650 }
  const sample = { entryId: reading.id, at: now, predicted: 630, basePrediction: 625, actual: 650, used: false }
  const row = firing('2-1-1-1', { entries: [reading], calibrations: [sample] })
  assert.deepEqual(await exchange(db, [row]), [row])
  assert.deepEqual(await exchange(db, []), [row])

  // An older client may change the entry without updating the comparison.
  const edited = { ...row, updatedAt: now + 1, entries: [{ ...reading, value: 640 }] }
  assert.deepEqual(await exchange(db, [edited]), [{ ...edited, calibrations: [{ ...sample, actual: 640 }] }])
  const deleted = { ...edited, updatedAt: now + 2, entries: [] }
  assert.deepEqual(await exchange(db, [deleted]), [{ ...deleted, calibrations: [] }])
  assert.deepEqual(await exchange(db, [row]), [{ ...deleted, calibrations: [] }])
})

test('rejects wrong or missing authorization, foreign origins and malformed data before accessing D1', async () => {
  const db = { prepare: () => assert.fail('invalid requests must not access D1') }
  const row = firing('1-1-1-1')
  for (const authorization of ['', 'Basic ' + token, 'Bearer incorrect', 'Bearer ' + token + 'x']) {
    assert.equal((await post(db, [row], { headers: { authorization } })).status, 401)
  }
  assert.equal((await post(db, [row], { headers: { origin: 'https://another.test' } })).status, 403)
  for (const rows of [null, [{}], [row, row], [{ ...row, updatedAt: 'soon' }],
    [{ ...row, deleted: true }], [{ ...row, remindedNodes: [500, 500] }],
    [{ ...row, date: '2026-02-30' }], [{ ...row, entries: [{ id: '1-2-3-4', at: now, kind: 'fan', value: 999 }] }]]) {
    assert.equal((await post(db, rows)).status, 400)
  }
  assert.equal((await post(db, [], { body: '{' })).status, 400)
  assert.equal((await post(db, [], { headers: { 'content-type': 'text/plain' } })).status, 415)
  const oversized = ' '.repeat(2 * 1024 * 1024 + 1)
  assert.equal((await post(db, [], { body: oversized })).status, 413)
  assert.equal((await post(db, [], { headers: { 'content-length': String(oversized.length) } })).status, 413)
})

async function until(condition) {
  for (let i = 0; i < 150; i++) {
    if (condition()) return
    await delay(20)
  }
  assert.fail('sync did not reach the expected state')
}

test('client uploads legacy firings on demand, preserves in-flight local edits, and retries after reconnection', async t => {
  const db = mockD1(t)
  const local = new Map()
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval })
  let online = true
  let fail = false
  let releaseReply
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/sync')
    requests++
    if (fail) return new Response(null, { status: 503 })
    const response = await onRequestPost({
      request: new Request(origin + url, { ...init, headers: { ...init.headers, origin } }),
      env: { DB: db, SYNC_TOKEN: token },
    })
    if (requests === 1) await new Promise(resolve => { releaseReply = resolve })
    return response
  })
  Object.defineProperties(globalThis, {
    window: { value: window, configurable: true },
    localStorage: { value: {
      getItem: key => local.get(key),
      setItem: (key, value) => local.set(key, value),
      removeItem: key => local.delete(key),
    }, configurable: true },
    navigator: { value: { get onLine() { return online } }, configurable: true },
  })

  const ready = ref(false)
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {} })
  function client() {
    let sync
    const app = renderer.createApp({ setup() {
      sync = useSync(ready, () => {})
      return () => h(Comment)
    } })
    app.mount({})
    return { app, sync }
  }
  let { app, sync } = client()
  t.after(() => app.unmount())
  t.after(() => {
    delete globalThis.window
    delete globalThis.localStorage
    Object.defineProperty(globalThis, 'navigator', originalNavigator)
  })

  const first = firing('1-1-1-1', {
    updatedAt: undefined, entries: [{ at: now, kind: 'wood' }],
  })
  // Seed the old IndexedDB format, before timestamps and entry IDs were added.
  await storage.restoreFirings([first, firing('1-1-1-2')])
  ready.value = true
  sync.setToken(token)
  await until(() => sync.state.value === '等待首次上传')
  assert.equal(requests, 0)
  const upload = sync.syncNow()
  await until(() => releaseReply)
  const firstUpload = await exchange(db, [])
  assert.equal(firstUpload.length, 2)
  assert.equal(firstUpload[0].updatedAt, now)
  assert.match(firstUpload[0].entries[0].id, /^\d+(-\d+){3}$/)

  const addWood = async id => {
    await storage.append(first.id, { id, kind: 'wood', at: now }, 'live')
    sync.localChanged()
  }
  await addWood('1-1-1-3')
  releaseReply()
  await upload
  assert.equal(sync.notice.value, '已上传 2 场烧制，之后自动同步')
  assert.equal((await storage.loadFirings())[0].entries.length, 2)
  await until(() => requests === 2 && sync.state.value.startsWith('已同步'))
  assert.equal((await exchange(db, []))[0].entries.length, 2)

  fail = true
  await addWood('1-1-1-4')
  await until(() => sync.state.value === '接口错误，待同步')
  assert.equal((await storage.loadFirings())[0].entries.length, 3)
  online = false
  window.dispatchEvent(new Event('offline'))
  await addWood('1-1-1-5')
  assert.equal(sync.state.value, '离线待同步')
  fail = false
  online = true
  window.dispatchEvent(new Event('online'))
  await until(() => requests === 4 && sync.state.value.startsWith('已同步'))
  const cloud = await exchange(db, [])
  assert.equal(cloud[0].entries.length, 4)

  app.unmount()
  ready.value = false
  local.clear()
  for (const row of cloud) await storage.removeFiring(row.id, false)
  const second = client()
  app = second.app
  sync = second.sync
  ready.value = true
  sync.setToken(token)
  await until(() => requests === 5 && sync.state.value.startsWith('已同步'))
  assert.deepEqual(await storage.loadFirings(), cloud)
  assert.deepEqual(await exchange(db, []), cloud)
})
