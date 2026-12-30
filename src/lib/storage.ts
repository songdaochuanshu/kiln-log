import { openDB, type DBSchema, type IDBPTransaction } from 'idb'
import { ignitionEntry, sameEntry, type Entry, type Firing } from './firing'
import { appendForecastSnapshot, type ForecastSnapshot } from './forecastVerification'
import {
  missedWoodBackfill, missedWoodReminder, stokeReminder, temperatureReminders,
  type MissedWoodReminder, type NodeReminder, type RecordSource, type StokeReminder,
} from './reminders'

interface KilnDB extends DBSchema {
  firings: { key: string; value: Firing }
}

function connect() {
  return openDB<KilnDB>('kiln-log', 1, {
    upgrade(db) {
      db.createObjectStore('firings', { keyPath: 'id' })
    },
    terminated() { connection = undefined },
  })
}

let connection: ReturnType<typeof connect> | undefined
function database() {
  return connection ??= connect().catch(reason => {
    connection = undefined
    throw reason
  })
}

type FiringStore = IDBPTransaction<KilnDB, ['firings'], 'readwrite'>['store']

async function transaction<T>(run: (store: FiringStore) => Promise<T>) {
  const tx = (await database()).transaction('firings', 'readwrite')
  try {
    const result = await run(tx.store)
    await tx.done
    return result
  } catch (reason) {
    // A failed request may also reject tx.done. Keep the original error for the UI.
    try { tx.abort() } catch { /* Already aborted or finished. */ }
    await tx.done.catch(() => {})
    throw reason
  }
}

export function newId() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

export function loadFirings() {
  return transaction(readFirings)
}

export function storeForecastSnapshot(id: string, snapshot: ForecastSnapshot) {
  return transaction(async store => {
    const firing = await store.get(id)
    if (!firing) return
    const current = firing.forecastSnapshots ?? []
    const snapshots = appendForecastSnapshot(current, snapshot)
    if (snapshots !== current) await store.put({ ...firing, forecastSnapshots: snapshots })
    return snapshots
  })
}

export function restoreFirings(firings: Firing[]) {
  return transaction(async store => {
    let added = 0
    for (const firing of firings) {
      if (await store.getKey(firing.id) !== undefined) continue
      await store.add(firing)
      added++
    }
    return { added, all: await readFirings(store) }
  })
}

async function readFirings(store: FiringStore) {
  const firings = await store.getAll()
  for (const firing of firings) {
    firing.entries.sort((a, b) => a.at - b.at)
    // Assign stable IDs once, even for identical events recorded in the same millisecond.
    if (!firing.entries.some(entry => !entry.id)) continue
    for (const entry of firing.entries) entry.id ||= newId()
    await store.put(firing)
  }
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

function writeEntries(id: string, change: (firing: Firing) => void) {
  // Read the latest firing and apply just this change in one transaction.
  return transaction(async store => {
    const firing = await store.get(id)
    if (!firing) throw new Error('这次烧制已删除，请刷新页面。')
    change(firing)
    firing.entries.sort((a, b) => a.at - b.at)
    await store.put(firing)
    return firing
  })
}

export async function append(id: string, entry: Entry, source: RecordSource) {
  let reminders: NodeReminder[] = []
  let stoke: StokeReminder | undefined
  let missedWood: MissedWoodReminder | undefined
  const firing = await writeEntries(id, firing => {
    if (entry.kind === 'ignition' && ignitionEntry(firing.entries)) throw new Error('这窑已点火，可在时间线修改点火时间。')
    reminders = temperatureReminders(firing, entry, source)
    if (reminders.length) {
      firing.remindedNodes = [...(firing.remindedNodes ?? []), ...reminders.map(node => node.temperature)]
    }
    missedWood = missedWoodReminder(firing, entry, source)
    if (missedWood) firing.missedWoodAskedAt = missedWood.detectedAt
    else stoke = stokeReminder(firing, entry, source)
    if (stoke) firing.stokeRemindedAt = entry.at
    if (entry.kind === 'wood' && firing.stokeRemindedAt !== undefined && entry.at >= firing.stokeRemindedAt) {
      delete firing.stokeRemindedAt
    }
    firing.entries.push(entry)
  })
  return { firing, reminders, stoke, missedWood }
}

export async function confirmMissedWood(id: string, prompt: MissedWoodReminder) {
  let entry: Entry | undefined
  const firing = await writeEntries(id, firing => {
    entry = missedWoodBackfill(firing, prompt, newId())
    if (!entry) return
    firing.entries.push(entry)
    if (firing.stokeRemindedAt !== undefined && firing.stokeRemindedAt <= prompt.detectedAt) {
      delete firing.stokeRemindedAt
    }
  })
  return { firing, entry }
}

export function reviseEntry(id: string, original: Entry, replacement: Entry | null) {
  return writeEntries(id, ({ entries }) => {
    const index = entries.findIndex(entry => entry.id === original.id)
    if (index < 0) throw new Error('这条记录已删除，请刷新页面。')
    if (!sameEntry(entries[index], original)) throw new Error('这条记录已被修改，请刷新页面后再编辑。')
    if (replacement) entries[index] = replacement
    else entries.splice(index, 1)
  })
}
