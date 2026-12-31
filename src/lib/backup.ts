import type { Entry, Firing } from './firing'
import { reconcileCalibrations } from './calibration'
import { FORECAST_SOURCES, validForecastRanges, type ForecastSnapshot } from './forecastVerification'

export function backupFile(firings: Firing[]) {
  const json = JSON.stringify({ format: 'kiln-log', version: 1, exportedAt: new Date(), firings: firings.map(reconcileCalibrations) })
  return new Blob([json], { type: 'application/json' })
}

export function validId(id: unknown): id is string {
  return typeof id === 'string' && /^\d+(-\d+){3}$/.test(id)
}

export function validTime(at: unknown): at is number {
  if (typeof at !== 'number' || !Number.isSafeInteger(at)) return false
  const year = new Date(at).getFullYear()
  return year >= 1 && year <= 9999
}

function validEntry(entry: Entry) {
  if (!entry || !validId(entry.id) || !validTime(entry.at)) return false
  if ('confirmed' in entry && (entry.kind !== 'fan' || entry.mode !== 'voltage' || entry.confirmed !== true)) return false
  switch (entry.kind) {
    case 'temperature':
      return Number.isInteger(entry.value) && entry.value >= 0 && entry.value <= 2000
    case 'fan':
      if (entry.mode !== undefined && entry.mode !== 'voltage') return false
      return Number.isInteger(entry.value) && entry.value >= 0 && entry.value <= (entry.mode ? 220 : 5)
    case 'door': return entry.value === '留缝' || entry.value === '关闭'
    case 'damper': return entry.value === '开' || entry.value === '关'
    case 'wood': return true
    case 'ignition': return !('value' in entry)
    case 'cone': return entry.value === '未倒' || entry.value === '倒了'
    case 'finish': return !('value' in entry)
    default: return false
  }
}

function uniqueIds(items: { id: string }[]) {
  return new Set(items.map(item => item.id)).size === items.length
}

function validSnapshot(snapshot: ForecastSnapshot) {
  return !!snapshot && FORECAST_SOURCES.includes(snapshot.source) &&
    validTime(snapshot.issuedAt) && validTime(snapshot.anchorAt) && snapshot.anchorAt <= snapshot.issuedAt &&
    validForecastRanges(snapshot.points)
}

export function validFiring(firing: Firing) {
  if (!firing || !validId(firing.id) || !validTime(firing.started)) return false
  if (typeof firing.name !== 'string' || !firing.name.trim() || firing.name.length > 40) return false
  if (typeof firing.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(firing.date)) return false
  if (firing.deleted !== undefined && firing.deleted !== false) return false
  if (firing.updatedAt !== undefined && !validTime(firing.updatedAt)) return false
  const nodes = firing.remindedNodes
  if (nodes !== undefined && (!Array.isArray(nodes) || !nodes.every(node =>
    Number.isInteger(node) && node >= 0 && node <= 2000) || new Set(nodes).size !== nodes.length)) return false
  if (firing.stokeRemindedAt !== undefined && !validTime(firing.stokeRemindedAt)) return false
  if (firing.missedWoodAskedAt !== undefined && !validTime(firing.missedWoodAskedAt)) return false
  const snapshots = firing.forecastSnapshots
  if (snapshots !== undefined && (!Array.isArray(snapshots) || !snapshots.every(validSnapshot))) return false
  const calibrations = firing.calibrations
  if (calibrations !== undefined && (!Array.isArray(calibrations) || !calibrations.every(c =>
    c && validTime(c.at) && Number.isFinite(c.predicted) && c.predicted >= 0 && c.predicted <= 2000 &&
    Number.isInteger(c.actual) && c.actual >= 0 && c.actual <= 2000 && typeof c.used === 'boolean' &&
    (c.entryId === undefined || validId(c.entryId)) &&
    (c.leadMinutes === undefined || (Number.isFinite(c.leadMinutes) && c.leadMinutes > 0 && c.leadMinutes <= 30)) &&
    (c.woodAt === undefined || (validTime(c.woodAt) && c.woodAt <= c.at)) &&
    (c.phase === undefined || ['dip', 'rise', 'tail', 'unknown'].includes(c.phase)) &&
    (c.basePrediction === undefined || (validId(c.entryId) && !c.used &&
      Number.isInteger(c.basePrediction) && c.basePrediction >= 0 && c.basePrediction <= 2000))))) return false
  const date = new Date(firing.date)
  return date.getUTCFullYear() > 0 && date.toISOString().slice(0, 10) === firing.date &&
    Array.isArray(firing.entries) && firing.entries.every(validEntry) && uniqueIds(firing.entries)
}

export function readBackup(text: string): Firing[] {
  const data = JSON.parse(text)
  if (data?.format !== 'kiln-log' || data.version !== 1 || !Array.isArray(data.firings) ||
    !data.firings.every(validFiring) || !uniqueIds(data.firings)) throw new Error('Invalid kiln-log backup')
  return data.firings.map(reconcileCalibrations)
}
