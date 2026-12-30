import { CONE_CHECK_TEMPERATURE, LATE_FIRE_TEMPERATURE, finishEntry, legacyFan, type Entry, type Firing } from './firing'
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

export interface MissedWoodReminder {
  startAt: number
  lowAt: number
  lowTemperature: number
  detectedAt: number
}

export type RecordSource = 'live' | 'backfill'

const MINUTE_MS = 60_000
const MISSED_WOOD = {
  windowMs: 5 * MINUTE_MS,
  earlyDrop: 8,
  lateDrop: 12,
}
const STOKE = {
  minimumComparisonMs: 45_000,
  maximumComparisonMs: 3 * MINUTE_MS,
  earlyWoodQuietMs: 10 * MINUTE_MS,
  lateWoodQuietMs: 5 * MINUTE_MS,
  doorQuietMs: 10 * MINUTE_MS,
  fanAndDamperQuietMs: 5 * MINUTE_MS,
  cooldownMs: 5 * MINUTE_MS,
}

export function stokeReminder(firing: Firing, entry: Entry, source: RecordSource): StokeReminder | undefined {
  if (source !== 'live' || entry.kind !== 'temperature' || finishEntry(firing.entries, entry.at) || entry.value >= CONE_CHECK_TEMPERATURE) return
  if (firing.stokeRemindedAt !== undefined && entry.at - firing.stokeRemindedAt < STOKE.cooldownMs) return

  const woodQuietMs = entry.value >= LATE_FIRE_TEMPERATURE ? STOKE.lateWoodQuietMs : STOKE.earlyWoodQuietMs
  // A stoke dip can run long and deep in late fire; while the temperature
  // is still below where it was when wood went in, it has not recovered
  // yet, so prompting for more wood is a false alarm (cap 15 minutes).
  const lastWood = firing.entries.filter(past => past.kind === 'wood' && past.at <= entry.at).at(-1)
  if (lastWood && entry.at - lastWood.at < 15 * MINUTE_MS) {
    const beforeWood = firing.entries.filter((past): past is Extract<Entry, { kind: 'temperature' }> =>
      past.kind === 'temperature' && past.at <= lastWood.at).at(-1)
    if (beforeWood && entry.value < beforeWood.value - 5) return
  }
  let previous: Extract<Entry, { kind: 'temperature' }> | undefined
  for (const past of firing.entries) {
    const age = entry.at - past.at
    if (age < 0) continue
    if (past.kind === 'wood' && age < woodQuietMs) return
    if (past.kind === 'door' && past.value === '关闭' && age < STOKE.doorQuietMs) return
    if ((past.kind === 'fan' && !past.confirmed) || past.kind === 'damper') {
      if (age < STOKE.fanAndDamperQuietMs) return
    }
    if (past.kind !== 'temperature') continue
    // Once this firing reaches the cone-check stage, a later dip should not prompt more wood.
    if (past.value >= CONE_CHECK_TEMPERATURE) return
    if (age >= STOKE.minimumComparisonMs && age <= STOKE.maximumComparisonMs
      && (!previous || past.at >= previous.at)) previous = past
  }
  if (!previous || entry.value > previous.value) return
  return { temperature: entry.value, previousTemperature: previous.value, comparisonMs: entry.at - previous.at }
}

function explainedDip(entries: Entry[], at: number) {
  return entries.some(entry => entry.at >= at - MISSED_WOOD.windowMs && entry.at <= at && (
    entry.kind === 'wood' || (entry.kind === 'fan' && !entry.confirmed) || entry.kind === 'damper' ||
    (entry.kind === 'door' && entry.value === '关闭')
  ))
}

export function missedWoodReminder(firing: Firing, entry: Entry, source: RecordSource): MissedWoodReminder | undefined {
  if (source !== 'live' || entry.kind !== 'temperature' || finishEntry(firing.entries, entry.at)) return
  const readings = firing.entries.filter((past): past is Extract<Entry, { kind: 'temperature' }> =>
    past.kind === 'temperature' && past.at >= entry.at - MISSED_WOOD.windowMs && past.at < entry.at)
  let i = readings.length - 1
  const last = readings[i]
  if (!last || entry.value <= last.value) return

  // Use the first reading at the bottom of a plateau and the last reading at the peak.
  while (i > 0 && readings[i - 1].value === last.value) i--
  const low = readings[i]
  let peak = low
  while (i > 0 && readings[i - 1].value >= readings[i].value) {
    const earlier = readings[--i]
    if (earlier.value > peak.value) peak = earlier
  }
  const minimumDrop = peak.value >= LATE_FIRE_TEMPERATURE ? MISSED_WOOD.lateDrop : MISSED_WOOD.earlyDrop
  if (peak.value - low.value < minimumDrop || peak.at >= low.at ||
    (firing.missedWoodAskedAt !== undefined && peak.at <= firing.missedWoodAskedAt) ||
    explainedDip(firing.entries, entry.at)) return
  return { startAt: peak.at, lowAt: low.at, lowTemperature: low.value, detectedAt: entry.at }
}

export function missedWoodBackfill(firing: Firing, prompt: MissedWoodReminder, id: string): Entry | undefined {
  if (finishEntry(firing.entries) || firing.missedWoodAskedAt !== prompt.detectedAt || explainedDip(firing.entries, prompt.detectedAt)) return
  return { kind: 'wood', id, at: prompt.startAt }
}

const doorClosed = (entries: Entry[]) => entries.some(entry => entry.kind === 'door' && entry.value === '关闭')
const damperClosed = (entries: Entry[]) => entries.some(entry => entry.kind === 'damper' && entry.value === '关')
const damperOpen = (entries: Entry[]) => entries.filter(entry => entry.kind === 'damper').at(-1)?.value === '开'
const fanReached = (voltage: number) => (entries: Entry[]) =>
  entries.some(entry => entry.kind === 'fan' && !legacyFan(entry) && entry.value >= voltage)

const TEMPERATURE_NODES: readonly TemperatureNode[] = [
  { temperature: 500, actions: [{ text: '关窑门（留缝排湿后）' }] },
  { temperature: 650, actions: [{ text: '架风机，开到 120V' }] },
  { temperature: 670, actions: [{ text: '合闸板（第一次）' }] },
  { temperature: 876, actions: [{ text: '再合闸板（第二次）' }] },
  {
    temperature: 1020,
    actions: [
      { text: '还原：合闸板（第三次），往里合一点' },
      { text: '风机调到 200V' },
    ],
  },
  { temperature: 1220, actions: [{ text: '釉开始成熟，勤看火照' }] },
  {
    temperature: 1240,
    actions: [
      { text: '驻火' },
      { text: '打开闸板' },
      { text: '停火以火照为准' },
    ],
  },
]

export const FORECAST_TARGETS = TEMPERATURE_NODES.map(node => node.temperature)

function pendingNodes(firing: Firing, at: number) {
  const entries = firing.entries.filter(entry => entry.at <= at)
  const lastTemperature = entries.filter(entry => entry.kind === 'temperature').at(-1)?.value
  const nodes = TEMPERATURE_NODES
    .filter(({ temperature }) => temperature > (lastTemperature ?? -1))
    .map(({ temperature, actions }) => ({
      temperature,
      actions: actions.filter(action => !action.done?.(entries)).map(action => action.text),
    }))
    .filter(node => node.actions.length > 0)
  return { lastTemperature, nodes }
}

export function temperatureReminders(firing: Firing, entry: Entry, source: RecordSource): NodeReminder[] {
  if (source !== 'live' || entry.kind !== 'temperature' || finishEntry(firing.entries, entry.at)) return []
  // Compare against the previous reading: pendingNodes uses the latest
  // temperature, which already includes this entry and would hide the node.
  const previous = firing.entries
    .filter((past): past is Extract<Entry, { kind: 'temperature' }> =>
      past.kind === 'temperature' && past.at < entry.at)
    .at(-1)?.value
  if (previous === undefined) return []
  return TEMPERATURE_NODES
    .filter(node => previous < node.temperature && entry.value >= node.temperature
      && !firing.remindedNodes?.includes(node.temperature))
    .map(node => ({ temperature: node.temperature, actions: node.actions.map(action => action.text) }))
}

export function nextTemperatureNode(
  firing: Firing, forecast?: Pick<Forecast, 'anchorAt' | 'targets'>,
) {
  const at = forecast?.anchorAt ?? Date.now()
  if (finishEntry(firing.entries, at)) return
  const { nodes } = pendingNodes(firing, at)
  const node = nodes[0]
  if (!node) return
  return { ...node, minutes: forecast?.targets.find(target => target.value === node.temperature)?.minutes ?? undefined }
}
