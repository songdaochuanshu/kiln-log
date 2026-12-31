import type { ForecastSnapshot } from './forecastVerification'

export type Action =
  | { kind: 'temperature'; value: number }
  | { kind: 'fan'; value: number; mode: 'voltage'; confirmed?: true }
  | { kind: 'wood' }
  | { kind: 'ignition' }
  | { kind: 'cone'; value: '未倒' | '倒了' }
  | { kind: 'finish' }
  | { kind: 'damper'; value: '开' | '关' }
  | { kind: 'door'; value: '留缝' | '关闭' }

// Only explicitly marked readings are voltages, including 0 V.
type LegacyFan = { kind: 'fan'; value: number; mode?: undefined; confirmed?: undefined }
export type Entry = (Action | LegacyFan) & { id: string; at: number }
export interface Firing {
  id: string
  updatedAt?: number
  deleted?: false
  name: string
  date: string
  started: number
  entries: Entry[]
  remindedNodes?: number[]
  stokeRemindedAt?: number
  missedWoodAskedAt?: number
  forecastSnapshots?: ForecastSnapshot[]
  calibrations?: Calibration[]
}

export type CalibrationPhase = 'dip' | 'rise' | 'tail' | 'unknown'

export interface Calibration {
  entryId?: string
  at: number
  predicted: number
  actual: number
  used: boolean
  /** The model's pre-correction estimate, retained for eligible independent readings. */
  basePrediction?: number
  leadMinutes?: number
  phase?: CalibrationPhase
  woodAt?: number
}

export const LATE_FIRE_TEMPERATURE = 1000
export const CONE_CHECK_TEMPERATURE = 1220

export const labels = {
  temperature: '温度', fan: '风机电压', wood: '添柴', damper: '闸板', door: '窑门', ignition: '点火', cone: '看火照', finish: '驻火',
}

export function legacyFan(entry: Entry) {
  return entry.kind === 'fan' && entry.mode !== 'voltage'
}

export function sameEntry(a: Entry, b: Entry) {
  if (a.id !== b.id || a.at !== b.at || a.kind !== b.kind) return false
  if (!('value' in a) || !('value' in b)) return true
  return a.value === b.value && legacyFan(a) === legacyFan(b) &&
    (a.kind !== 'fan' || b.kind !== 'fan' || a.confirmed === b.confirmed)
}

export function doorLabel(value: '留缝' | '关闭') {
  return value === '留缝' ? '窑门留缝' : '关窑门'
}

export function describe(entry: Entry) {
  switch (entry.kind) {
    case 'temperature': return entry.value + ' °C'
    case 'fan':
      if (legacyFan(entry)) return '风机旧档位 ' + entry.value + (entry.value === 0 ? '（关）' : '')
      if (entry.confirmed) return '确认风机电压 · ' + entry.value + 'V'
      return entry.value ? '风机 ' + entry.value + 'V' : '风机关闭 0V'
    case 'wood': return '添柴'
    case 'ignition': return labels.ignition
    case 'cone': return '看火照 · ' + entry.value
    case 'finish': return '驻火'
    case 'door': return doorLabel(entry.value)
    case 'damper': return '闸板' + (entry.value === '开' ? '打开' : '关闭')
  }
}

export function latest<K extends Entry['kind']>(firing: Firing, kind: K, at = Infinity) {
  for (let i = firing.entries.length - 1; i >= 0; i--) {
    const entry = firing.entries[i]
    if (entry.kind === kind && entry.at <= at) return entry as Extract<Entry, { kind: K }>
  }
}

export function lastWoodTime(entries: Entry[], now: number) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]
    if (entry.kind === 'wood' && entry.at <= now) {
      return { at: entry.at, minutesAgo: Math.floor((now - entry.at) / 60_000) }
    }
  }
}

export function timelineEntries(entries: Entry[], operationsOnly: boolean) {
  return operationsOnly ? entries.filter(entry => entry.kind !== 'temperature') : entries
}

type TimelineReading = Extract<Entry, { kind: 'temperature' }>
type TimelineRow = { id: string; entry: Entry } | { id: string; readings: TimelineReading[] }

export function timelineRows(entries: Entry[], fold: boolean): TimelineRow[] {
  const rows: TimelineRow[] = []
  let run: TimelineReading[] = []
  function flush() {
    if (run.length === 1) rows.push({ id: run[0].id, entry: run[0] })
    if (run.length > 1) rows.push({ id: 'temperatures-' + run[0].id, readings: run })
    run = []
  }
  for (const entry of entries) {
    if (fold && entry.kind === 'temperature') {
      run.push(entry)
    } else {
      flush()
      rows.push({ id: entry.id, entry })
    }
  }
  flush()
  return rows.reverse()
}

export function expandedTimelineRows(rows: TimelineRow[], expanded: ReadonlySet<string>): TimelineRow[] {
  return rows.flatMap(row => 'readings' in row && expanded.has(row.id)
    ? [row, ...row.readings.slice().reverse().map(entry => ({ id: entry.id, entry }))]
    : [row])
}

export function ignitionEntry(entries: Entry[]) {
  return entries.find(entry => entry.kind === 'ignition')
}

export function finishEntry(entries: Entry[], at = Infinity) {
  return entries.find(entry => entry.kind === 'finish' && entry.at <= at)
}

export function peak(firing: Firing, through = Infinity) {
  let max: number | undefined
  for (const entry of firing.entries) {
    if (entry.kind === 'temperature' && entry.at <= through) max = Math.max(max ?? 0, entry.value)
  }
  return max
}

export function lastUpdate(firing: Firing) {
  return firing.entries.at(-1)?.at ?? firing.started
}

function pad(number: number) {
  return String(number).padStart(2, '0')
}

export function localDate(time = Date.now()) {
  const date = new Date(time)
  return [String(date.getFullYear()).padStart(4, '0'), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}

export function clock(time: number) {
  const date = new Date(time)
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':')
}

export function elapsed(ms: number, seconds = false) {
  const total = Math.floor(ms / 1000)
  const minutes = Math.floor(total / 60)
  const parts = seconds ? [minutes, total % 60] : [Math.floor(minutes / 60), minutes % 60]
  return parts.map(pad).join(':')
}
