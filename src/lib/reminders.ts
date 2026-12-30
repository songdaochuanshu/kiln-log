import { LATE_FIRE_TEMPERATURE, legacyFan, type Entry, type Firing } from './firing'
import type { Forecast } from './forecast'

interface NodeAction {
  text: string
  done?: (entries: Entry[]) => boolean
}

interface TemperatureNode {
  temperature: number
  actions: NodeAction[]
}

export interface NodeReminder {
  temperature: number
  actions: string[]
}

export interface StokeReminder {
  temperature: number
  previousTemperature: number
  comparisonMs: number
}

export type RecordSource = 'live' | 'backfill'

const MINUTE_MS = 60_000
const STOKE = {
  minimumComparisonMs: 45_000,
  maximumComparisonMs: 3 * MINUTE_MS,
  earlyWoodQuietMs: 10 * MINUTE_MS,
  lateWoodQuietMs: 5 * MINUTE_MS,
  doorQuietMs: 10 * MINUTE_MS,
  fanAndDamperQuietMs: 5 * MINUTE_MS,
  cooldownMs: 5 * MINUTE_MS,
  coneCheckTemperature: 1220,
}

export function stokeReminder(firing: Firing, entry: Entry, source: RecordSource): StokeReminder | undefined {
  if (source !== 'live' || entry.kind !== 'temperature' || entry.value >= STOKE.coneCheckTemperature) return
  if (firing.stokeRemindedAt !== undefined && entry.at - firing.stokeRemindedAt < STOKE.cooldownMs) return

  const woodQuietMs = entry.value >= LATE_FIRE_TEMPERATURE ? STOKE.lateWoodQuietMs : STOKE.earlyWoodQuietMs
  let previous: Extract<Entry, { kind: 'temperature' }> | undefined
  for (const past of firing.entries) {
    const age = entry.at - past.at
    if (age < 0) continue
    if (past.kind === 'wood' && age < woodQuietMs) return
    if (past.kind === 'door' && past.value === '关闭' && age < STOKE.doorQuietMs) return
    if (past.kind === 'fan' || past.kind === 'damper') {
      if (age < STOKE.fanAndDamperQuietMs) return
    }
    if (past.kind !== 'temperature') continue
    // Once this firing reaches the cone-check stage, a later dip should not prompt more wood.
    if (past.value >= STOKE.coneCheckTemperature) return
    if (age >= STOKE.minimumComparisonMs && age <= STOKE.maximumComparisonMs
      && (!previous || past.at >= previous.at)) previous = past
  }
  if (!previous || entry.value > previous.value) return
  return { temperature: entry.value, previousTemperature: previous.value, comparisonMs: entry.at - previous.at }
}

const doorClosed = (entries: Entry[]) => entries.some(entry => entry.kind === 'door' && entry.value === '关闭')
const damperClosed = (entries: Entry[]) => entries.some(entry => entry.kind === 'damper' && entry.value === '关')
const damperOpen = (entries: Entry[]) => entries.filter(entry => entry.kind === 'damper').at(-1)?.value === '开'
const fanReached = (voltage: number) => (entries: Entry[]) =>
  entries.some(entry => entry.kind === 'fan' && !legacyFan(entry) && entry.value >= voltage)

const TEMPERATURE_NODES: readonly TemperatureNode[] = [
  { temperature: 500, actions: [{ text: '关窑门（留缝排湿后）', done: doorClosed }] },
  { temperature: 650, actions: [{ text: '架风机，开到 120V', done: fanReached(120) }] },
  { temperature: 670, actions: [{ text: '合闸板（第一次）', done: damperClosed }] },
  { temperature: 876, actions: [{ text: '再合闸板（第二次）', done: damperClosed }] },
  {
    temperature: 1000,
    actions: [
      { text: '再合闸板（第三次）', done: damperClosed },
      { text: '风机推到 200V', done: fanReached(200) },
    ],
  },
  { temperature: 1220, actions: [{ text: '釉开始成熟，勤看火照' }] },
  {
    temperature: 1240,
    actions: [
      { text: '驻火' },
      { text: '打开闸板', done: damperOpen },
      { text: '停火以火照为准' },
    ],
  },
]

function pendingNodes(firing: Firing, at: number) {
  const entries = firing.entries.filter(entry => entry.at <= at)
  const lastTemperature = entries.filter(entry => entry.kind === 'temperature').at(-1)?.value
  const nodes = TEMPERATURE_NODES
    .filter(({ temperature }) => temperature > (lastTemperature ?? -1) && !firing.remindedNodes?.includes(temperature))
    .map(({ temperature, actions }) => ({
      temperature,
      actions: actions.filter(action => !action.done?.(entries)).map(action => action.text),
    }))
    .filter(node => node.actions.length > 0)
  return { lastTemperature, nodes }
}

export function temperatureReminders(firing: Firing, entry: Entry, source: RecordSource): NodeReminder[] {
  if (source !== 'live' || entry.kind !== 'temperature') return []
  const { lastTemperature, nodes } = pendingNodes(firing, entry.at)
  if (lastTemperature === undefined) return []
  return nodes.filter(node => entry.value >= node.temperature)
}

export function nextTemperatureNode(
  firing: Firing, forecast?: Pick<Forecast, 'anchorAt' | 'current' | 'ratePer10'>,
) {
  const { nodes, lastTemperature } = pendingNodes(firing, forecast?.anchorAt ?? Date.now())
  const node = nodes[0]
  if (!node) return
  const current = forecast?.current ?? lastTemperature
  const rate = forecast?.ratePer10
  const minutes = current !== undefined && rate !== undefined && rate > 0
    ? Math.max(0, Math.ceil((node.temperature - current) / rate * 10))
    : undefined
  return { ...node, minutes }
}
