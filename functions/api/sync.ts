import { parseSync } from '../../src/lib/syncData'

interface Statement {
  bind(...values: (string | number | null)[]): Statement
  run(): Promise<unknown>
}

interface Env {
  SYNC_TOKEN?: string
  DB: {
    prepare(sql: string): Statement
    batch(statements: Statement[]): Promise<{ results: { json: string }[] }[]>
  }
}

const MAX_BODY_BYTES = 2 * 1024 * 1024
const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS firings (
  id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL
)`
const UPSERT = `INSERT INTO firings (id, json, updated_at, deleted)
  SELECT value ->> '$.id', value, value ->> '$.updatedAt', (value ->> '$.deleted') IS 1
  FROM json_each(?) WHERE true
  ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, deleted = excluded.deleted
  WHERE excluded.deleted > firings.deleted
    OR (excluded.deleted = firings.deleted AND excluded.updated_at > firings.updated_at)`

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function authorized(header: string | null, expected?: string) {
  const token = /^Bearer (\S+)$/i.exec(header ?? '')?.[1]
  if (!expected || !token) return false
  // Hash to equal-sized buffers before using the Workers constant-time primitive.
  const encoder = new TextEncoder()
  const [given, secret] = await Promise.all([token, expected].map(value =>
    crypto.subtle.digest('SHA-256', encoder.encode(value))))
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean
  }
  return subtle.timingSafeEqual(given, secret)
}

async function readRows(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json({ error: 'unsupported-media-type' }, 415)
  }
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) return json({ error: 'too-large' }, 413)
  const reader = request.body?.getReader()
  if (!reader) return json({ error: 'bad-json' }, 400)

  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let body = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {})
        return json({ error: 'too-large' }, 413)
      }
      body += decoder.decode(value, { stream: true })
    }
    return parseSync(JSON.parse(body + decoder.decode())) ?? json({ error: 'bad-input' }, 400)
  } catch {
    return json({ error: 'bad-json' }, 400)
  } finally {
    reader.releaseLock()
  }
}

export async function onRequestPost({ request, env }: { request: Request; env: Env }) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return json({ error: 'forbidden' }, 403)
  try {
    if (!await authorized(request.headers.get('authorization'), env.SYNC_TOKEN)) {
      return json({ error: 'unauthorized' }, 401)
    }
    const rows = await readRows(request)
    if (rows instanceof Response) return rows
    const db = env.DB
    await db.prepare(CREATE_TABLE).run()
    // D1 executes a batch atomically. Keep the read in the same batch as the upserts.
    const select = db.prepare('SELECT json FROM firings ORDER BY id')
    const statements = rows.length ? [db.prepare(UPSERT).bind(JSON.stringify(rows)), select] : [select]
    const results = await db.batch(statements)
    const merged = results[results.length - 1].results
    return json({ firings: merged.map(row => JSON.parse(row.json)) })
  } catch {
    return json({ error: 'sync-error' }, 500)
  }
}
