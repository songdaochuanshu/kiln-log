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

export function newId() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

export async function loadFirings() {
  // Assign stable IDs once, even for identical events recorded in the same millisecond.
  const tx = (await database()).transaction('firings', 'readwrite')
  const firings = await tx.store.getAll()
  for (const firing of firings) {
    if (!firing.entries.some(entry => !entry.id)) continue
    for (const entry of firing.entries) entry.id ??= newId()
    await tx.store.put(firing)
  }
  await tx.done
  return firings
}

export async function createFiring(name: string, date: string) {
  const started = Date.now()
  const id = newId()
  const firing: Firing = { id, name, date, started, entries: [] }
  await (await database()).add('firings', firing)
  return firing
}

export async function removeFiring(id: string) {
  await (await database()).delete('firings', id)
}

async function writeEntries(id: string, change: (entries: Entry[]) => void) {
  // Read the latest firing and apply just this change in one transaction.
  const tx = (await database()).transaction('firings', 'readwrite')
  const firing = await tx.store.get(id)
  if (!firing) throw new Error('这次烧制已删除，请刷新页面。')
  change(firing.entries)
  firing.entries.sort((a, b) => a.at - b.at)
  await Promise.all([tx.store.put(firing), tx.done])
  return firing
}

export function append(id: string, entry: Entry) {
  return writeEntries(id, entries => entries.push(entry))
}

export function reviseEntry(id: string, entryId: string, replacement: Entry | null) {
  return writeEntries(id, entries => {
    const index = entries.findIndex(entry => entry.id === entryId)
    if (index < 0) throw new Error('这条记录已删除，请刷新页面。')
    if (replacement) entries[index] = replacement
    else entries.splice(index, 1)
  })
}
