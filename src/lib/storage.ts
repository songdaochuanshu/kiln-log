import { openDB, type DBSchema } from 'idb'
import type { Entry, Firing } from './firing'

interface KilnDB extends DBSchema {
  firings: { key: string; value: Firing }
}

function connect() {
  return openDB<KilnDB>('kiln-log', 1, {
    upgrade(db) {
      db.createObjectStore('firings', { keyPath: 'id' })
    },
  })
}

let connection: ReturnType<typeof connect> | undefined
function database() {
  return connection ??= connect()
}

export async function loadFirings() {
  return (await database()).getAll('firings')
}

export async function createFiring(name: string, date: string) {
  const started = Date.now()
  const id = crypto.getRandomValues(new Uint32Array(4)).join('-')
  const firing: Firing = { id, name, date, started, entries: [] }
  await (await database()).add('firings', firing)
  return firing
}

export async function removeFiring(id: string) {
  await (await database()).delete('firings', id)
}

export async function append(id: string, entry: Entry) {
  // Read and append in one transaction so two tabs cannot overwrite one another.
  const tx = (await database()).transaction('firings', 'readwrite')
  const firing = await tx.store.get(id)
  if (!firing) throw new Error('这次烧制已删除，请刷新页面。')
  firing.entries.push(entry)
  firing.entries.sort((a, b) => a.at - b.at)
  await Promise.all([tx.store.put(firing), tx.done])
  return firing
}
