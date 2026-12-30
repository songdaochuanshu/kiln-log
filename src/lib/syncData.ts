import { validFiring, validId, validTime } from './backup'
import { reconcileCalibrations } from './calibration'
import type { Firing } from './firing'

export type LiveFiring = Firing & { updatedAt: number; deleted?: false }
export type Tombstone = { id: string; updatedAt: number; deleted: true }
export type SyncFiring = LiveFiring | Tombstone

export function legacyUpdatedAt(firing: Firing) {
  return firing.entries.reduce((latest, entry) => Math.max(latest, entry.at), firing.started)
}

export function nextUpdatedAt(firing: Firing) {
  return Math.max(Date.now(), (firing.updatedAt ?? legacyUpdatedAt(firing)) + 1)
}

function validRow(row: SyncFiring) {
  if (!row || !validId(row.id) || !validTime(row.updatedAt)) return false
  if (row.deleted === true) return Object.keys(row).length === 3
  return (row.deleted === undefined || row.deleted === false) && validFiring(row)
}

export function parseSync(raw: unknown): SyncFiring[] | undefined {
  const rows = (raw as { firings?: SyncFiring[] } | null)?.firings
  if (!Array.isArray(rows) || !rows.every(validRow)) return
  if (new Set(rows.map(row => row.id)).size === rows.length) {
    return rows.map(row => row.deleted ? row : reconcileCalibrations(row))
  }
}
