import { openDB, type DBSchema, type IDBPTransaction } from 'idb'
import { legacyUpdatedAt, nextUpdatedAt, type LiveFiring, type SyncFiring, type Tombstone } from './syncData'
import { finishEntry, ignitionEntry, sameEntry, type Entry, type Firing } from './firing'
import { canLearnCalibration, reconcileCalibrations } from './calibration'
import { forecast } from './forecast'
import { appendForecastSnapshot, type ForecastSnapshot } from './forecastVerification'
import {
  missedWoodBackfill, missedWoodReminder, stokeReminder, temperatureReminders,
  type MissedWoodReminder, type NodeReminder, type RecordSource, type StokeReminder,
} from './reminders'

interface KilnDB extends DBSchema {
  firings: { key: string; value: Firing | Tombstone }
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
  return transaction(async store => liveFirings(await readRows(store)))
}

function liveFirings(rows: SyncFiring[]) {
  return rows.filter(row => !row.deleted)
}

export function storeForecastSnapshot(id: string, snapshot: ForecastSnapshot) {
  return transaction(async store => {
    const firing = await store.get(id)
    if (!firing || firing.deleted || finishEntry(firing.entries, snapshot.issuedAt)) return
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
      await store.add(reconcileCalibrations(firing))
      added++
    }
    return { added, all: liveFirings(await readRows(store)) }
  })
}

async function readRows(store: FiringStore): Promise<SyncFiring[]> {
  const rows: SyncFiring[] = []
  for (const firing of await store.getAll()) {
    if (firing.deleted) {
      rows.push(firing)
      continue
    }
    firing.entries.sort((a, b) => a.at - b.at)
    // Keep old records and their generated entry IDs stable across sync attempts.
    const needsUpdate = firing.updatedAt === undefined || firing.entries.some(entry => !entry.id)
    for (const entry of firing.entries) entry.id ||= newId()
    const normalized = reconcileCalibrations(firing)
    const row = { ...normalized, updatedAt: firing.updatedAt ?? legacyUpdatedAt(firing) }
    if (needsUpdate || normalized !== firing) await store.put(row)
    rows.push(row)
  }
  return rows
}

export function loadSyncRows() {
  return transaction(readRows)
}

export function applySyncRows(incoming: SyncFiring[]) {
  return transaction(async store => {
    const rows = new Map((await readRows(store)).map(row => [row.id, row]))
    for (const row of incoming) {
      const local = rows.get(row.id)
      // Compare with the current store, including writes made during the request.
      if (local && ((local.deleted && !row.deleted) ||
        (!!local.deleted === !!row.deleted && local.updatedAt > row.updatedAt))) continue
      if (!row.deleted) row.entries.sort((a, b) => a.at - b.at)
      if (local && JSON.stringify(local) === JSON.stringify(row)) continue
      rows.set(row.id, row)
      await store.put(row)
    }
    return liveFirings([...rows.values()])
  })
}

export async function createFiring(name: string, date: string) {
  const started = Date.now()
  const id = newId()
  const firing: LiveFiring = { id, name, date, started, updatedAt: started, entries: [] }
  await (await database()).add('firings', firing)
  return firing
}

export async function removeFiring(id: string, keepTombstone: boolean) {
  if (!keepTombstone) {
    await (await database()).delete('firings', id)
    return
  }
  await transaction(async store => {
    const firing = await store.get(id)
    if (!firing || firing.deleted) return
    const updatedAt = nextUpdatedAt(firing)
    await store.put({ id, updatedAt, deleted: true })
  })
}

function writeEntries(id: string, change: (firing: Firing) => void) {
  // Read the latest firing and apply just this change in one transaction.
  return transaction(async store => {
    const stored = await store.get(id)
    if (!stored || stored.deleted) throw new Error('这次烧制已删除，请刷新页面。')
    stored.entries.sort((a, b) => a.at - b.at)
    const firing = reconcileCalibrations(stored)
    const updatedAt = nextUpdatedAt(firing)
    change(firing)
    firing.updatedAt = updatedAt
    firing.entries.sort((a, b) => a.at - b.at)
    const updated = reconcileCalibrations(firing)
    await store.put(updated)
    return updated
  })
}

export async function append(id: string, entry: Entry, source: RecordSource, prediction?: { used: boolean; others: Firing[] }) {
  let reminders: NodeReminder[] = []
  let stoke: StokeReminder | undefined
  let missedWood: MissedWoodReminder | undefined
  const firing = await writeEntries(id, firing => {
    if (entry.kind === 'ignition' && ignitionEntry(firing.entries)) throw new Error('这窑已点火，可在时间线修改点火时间。')
    if (entry.kind === 'finish' && finishEntry(firing.entries)) throw new Error('这窑已驻火，可在时间线修改驻火时间。')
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
    if (source === 'live' && entry.kind === 'temperature') {
      const estimate = forecast(firing, prediction?.others ?? [], entry.at)
      if (estimate.status === 'ready' && !estimate.stale && estimate.current !== undefined) {
        const used = prediction?.used ?? false
        const basePrediction = !used && canLearnCalibration(firing.entries, entry.at, entry.id)
          ? estimate.baseCurrent : undefined
        firing.calibrations = [...(firing.calibrations ?? []), {
          entryId: entry.id, at: entry.at, predicted: estimate.current, actual: entry.value, used,
          ...(basePrediction === undefined ? {} : { basePrediction, leadMinutes: estimate.leadMinutes, phase: estimate.phase, ...(estimate.woodAt === undefined ? {} : { woodAt: estimate.woodAt }) }),
        }]
      }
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
    if (replacement?.kind === 'finish' && entries.some(entry => entry.kind === 'finish' && entry.id !== original.id)) {
      throw new Error('这窑已驻火，请保留一条驻火记录。')
    }
    if (replacement) entries[index] = replacement
    else entries.splice(index, 1)
  })
}
