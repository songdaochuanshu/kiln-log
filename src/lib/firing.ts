export type Action =
  | { kind: 'temperature'; value: number }
  | { kind: 'fan'; value: number; mode: 'voltage' }
  | { kind: 'wood' }
  | { kind: 'damper'; value: '开' | '关' }

// Old fan readings have no mode. A newly entered voltage of 1–5 is unambiguous.
type LegacyFan = { kind: 'fan'; value: number; mode?: undefined }
export type Entry = (Action | LegacyFan) & { id: string; at: number }
export interface Firing {
  id: string
  name: string
  date: string
  started: number
  entries: Entry[]
}

export const labels = {
  temperature: '温度', fan: '风机电压', wood: '添柴', damper: '闸板',
}

export function legacyFan(entry: Entry) {
  return entry.kind === 'fan' && !entry.mode && entry.value >= 1 && entry.value <= 5
}

export function describe(entry: Entry) {
  switch (entry.kind) {
    case 'temperature': return entry.value + ' °C'
    case 'fan':
      if (legacyFan(entry)) return '风机（旧值 ' + entry.value + '）'
      return entry.value ? '风机 ' + entry.value + 'V' : '风机关闭'
    case 'wood': return '添柴'
    case 'damper': return '闸板' + (entry.value === '开' ? '打开' : '关闭')
  }
}

export function latest<K extends Entry['kind']>(firing: Firing, kind: K) {
  for (let i = firing.entries.length - 1; i >= 0; i--) {
    const entry = firing.entries[i]
    if (entry.kind === kind) return entry as Extract<Entry, { kind: K }>
  }
}

export function peak(firing: Firing) {
  let max: number | undefined
  for (const entry of firing.entries) {
    if (entry.kind === 'temperature') max = Math.max(max ?? 0, entry.value)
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
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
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
