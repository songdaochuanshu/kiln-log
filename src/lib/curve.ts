import { clock, elapsed, finishEntry, ignitionEntry, lastUpdate, localDate, peak, type Entry, type Firing } from './firing'
import { LIVE_WINDOW } from './forecast'

export const colors = {
  temperature: '#ff9757', fan: '#94d9c7', wood: '#ffd27f', damper: '#f7f1e5', door: '#a8c8ff',
  ignition: '#ffa5ae', cone: '#ffe08a', finish: '#ff7a59', compare: '#a3beb8', muted: '#ccc3b2', background: '#242421', forecast: '#c4a6e8',
}

export interface ChartForecast {
  anchorAt: number
  current: number
  points: { at: number; low: number; high: number; value: number }[]
}

type Context = CanvasRenderingContext2D
type Reading = Extract<Entry, { kind: 'temperature' }>
type Operation = Exclude<Entry, Reading>['kind']

function readings(firing: Firing) {
  return firing.entries.filter((e): e is Reading => e.kind === 'temperature')
}

export const curveTiming = '上行是本窑钟点，下行是经过时间。各窑从点火起算，无点火则取新建和首笔记录的较早时间。'

function fallbackStart(firing: Firing) {
  return Math.min(firing.started, firing.entries[0]?.at ?? firing.started)
}

export function curveClock(start: number, at: number, seconds = false) {
  const dateOffset = (Date.parse(localDate(at)) - Date.parse(localDate(start))) / 86_400_000
  const day = dateOffset === 1 ? '次日 ' : dateOffset === -1 ? '前日 '
    : dateOffset > 1 ? '+' + dateOffset + '日 ' : dateOffset < -1 ? dateOffset + '日 ' : ''
  return day + clock(at).slice(0, seconds ? 8 : 5)
}

export function curveTick(start: number, offset: number, seconds: boolean, clockSeconds = false) {
  return {
    clock: curveClock(start, start + offset, clockSeconds),
    elapsed: (offset < 0 ? '−' : '') + elapsed(Math.abs(offset), seconds),
  }
}

export function curveSummary(firing: Firing, now: number, recording = false) {
  const ignition = ignitionEntry(firing.entries)
  const start = ignition?.at ?? fallbackStart(firing)
  const last = firing.entries.filter(entry => entry.at <= now).at(-1)?.at ?? Math.min(firing.started, now)
  const finish = finishEntry(firing.entries, now)
  const live = !finish && recording && now - last <= LIVE_WINDOW
  const end = finish?.at ?? (live ? now : last)
  const minutes = Math.max(0, Math.floor((end - start) / 60_000))
  const hours = Math.floor(minutes / 60)
  const duration = (hours ? hours + ' 小时' : '') + (minutes % 60 || !hours ? ' ' + minutes % 60 + ' 分钟' : '')
  const ending = finish ? '驻火 ' : live ? '现在 ' : '末次记录 '
  return curveClock(start, start) + (ignition ? ' 点火' : ' 起算') + ' → ' + ending +
    curveClock(start, end) + '，' + (ignition ? '已烧 ' : '经过 ') + duration.trim()
}

export function marker(ctx: Context, kind: Operation, x: number, y: number, radius = 6, fallen = false) {
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = colors[kind]
  ctx.strokeStyle = colors.background
  ctx.lineWidth = 1.5
  ctx.beginPath()
  if (kind === 'wood') {
    ctx.moveTo(0, -radius - 1)
    ctx.lineTo(radius + 1, radius)
    ctx.lineTo(-radius - 1, radius)
  } else if (kind === 'ignition') {
    ctx.moveTo(-radius, radius)
    ctx.lineTo(-radius, -radius)
    ctx.lineTo(radius, -radius)
    ctx.lineTo(radius / 2, -radius / 2)
    ctx.lineTo(radius, 0)
    ctx.lineTo(-radius + 2.5, 0)
    ctx.lineTo(-radius + 2.5, radius)
  } else if (kind === 'cone') {
    if (fallen) ctx.rotate(Math.PI / 3)
    ctx.moveTo(0, -radius - 2)
    ctx.lineTo(radius - 1, radius)
    ctx.lineTo(-radius + 1, radius)
  } else if (kind === 'finish') {
    ctx.arc(0, 0, radius + 1, 0, Math.PI * 2)
  } else if (kind === 'door') {
    ctx.arc(0, 0, radius, 0, Math.PI * 2)
  } else {
    if (kind === 'damper') ctx.rotate(Math.PI / 4)
    ctx.rect(-radius + 1, -radius + 1, 2 * radius - 2, 2 * radius - 2)
  }
  ctx.closePath()
  if (kind === 'door') {
    ctx.fillStyle = colors.background
    ctx.strokeStyle = colors.door
    ctx.lineWidth = 2
  }
  ctx.fill()
  ctx.stroke()
  if (kind === 'finish') {
    ctx.fillStyle = colors.background
    ctx.fillRect(-radius / 2, -radius / 2, radius, radius)
  }
  ctx.restore()
}

export function drawCurve(
  ctx: Context, width: number, height: number, firing: Firing, other?: Firing,
  forecast?: ChartForecast,
) {
  const points = readings(firing)
  const reference = other ? readings(other) : []
  const forecastEnd = forecast?.points.at(-1)?.at
  const maximum = Math.max(peak(firing) ?? 0, other ? peak(other) ?? 0 : 0,
    forecast ? Math.max(...forecast.points.map(p => p.high)) : 0)
  const top = maximum === 0 ? 1200 : Math.ceil(maximum / 200) * 200
  const ignition = ignitionEntry(firing.entries)
  const otherIgnition = other && ignitionEntry(other.entries)
  const start = ignition?.at ?? fallbackStart(firing)
  const otherStart = other ? otherIgnition?.at ?? fallbackStart(other) : 0
  const duration = Math.max(4000, lastUpdate(firing) - start,
    other ? lastUpdate(other) - otherStart : 0,
    forecastEnd ? forecastEnd - start : 0)
  // Keep any entries recorded before ignition visible at negative elapsed times.
  const earliest = Math.min(0, (firing.entries[0]?.at ?? start) - start,
    (other?.entries[0]?.at ?? otherStart) - otherStart)
  const seconds = duration - earliest < 3600000
  const unit = seconds ? 1000 : 60000
  const intervals = width < 360 ? 3 : 4
  const step = Math.ceil((duration - earliest) / (unit * intervals)) * unit
  const firstTick = Math.floor(earliest / step)
  const lastTick = earliest === 0 ? intervals : Math.ceil(duration / step)
  const span = (lastTick - firstTick) * step
  const left = 46, right = width - 24, bottom = height - 62
  const x = (ms: number) => left + (right - left) * (ms - firstTick * step) / span
  const y = (value: number) => bottom - (bottom - 24) * value / top

  ctx.save()
  ctx.fillStyle = colors.muted
  ctx.font = '12px monospace'
  ctx.fillText('°C', 13, 12)
  ctx.textAlign = 'right'
  ctx.strokeStyle = '#494840'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i <= 4; i++) {
    const value = top * i / 4
    ctx.fillText(String(value), left - 10, y(value) + 4)
    ctx.moveTo(left, y(value))
    ctx.lineTo(right, y(value))
  }
  ctx.stroke()
  for (let i = firstTick; i <= lastTick; i++) {
    const ms = i * step
    const tick = curveTick(start, ms, seconds, step < 60_000)
    ctx.font = '11px monospace'
    ctx.textAlign = i === firstTick ? 'left' : i === lastTick ? 'right' : 'center'
    ctx.fillText(tick.clock, x(ms) + (i === firstTick ? -18 : i === lastTick ? 18 : 0), bottom + 20)
    ctx.font = '12px monospace'
    ctx.textAlign = 'center'
    ctx.fillText(tick.elapsed, x(ms), bottom + 37)
  }
  ctx.font = '12px sans-serif'
  ctx.fillText(seconds ? '经过时间（分:秒）' : '经过时间（时:分）', width / 2, height - 3)

  function trace(series: Reading[], start: number, comparison: boolean) {
    if (!series.length) return
    ctx.save()
    ctx.strokeStyle = ctx.fillStyle = comparison ? colors.compare : colors.temperature
    ctx.lineWidth = comparison ? 2 : 3
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    if (comparison) ctx.setLineDash([6, 5])
    ctx.beginPath()
    for (const p of series) ctx.lineTo(x(p.at - start), y(p.value))
    // Reuse the measured path for the halo. No blur passes or frame loop on the canvas.
    if (!comparison) {
      ctx.save()
      ctx.strokeStyle = '#ff5316'
      ctx.lineWidth = 15
      ctx.globalAlpha = .09
      ctx.stroke()
      ctx.lineWidth = 8
      ctx.globalAlpha = .23
      ctx.stroke()
      ctx.restore()
    }
    ctx.stroke()
    for (const p of series) {
      ctx.beginPath()
      ctx.arc(x(p.at - start), y(p.value), comparison ? 3 : 4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  if (other) trace(reference, otherStart, true)
  trace(points, start, false)

  // Forecast: interval band plus a dashed centre line from the anchor.
  if (forecast && forecast.points.length && points.length) {
    ctx.save()
    const anchorX = x(forecast.anchorAt - start)
    ctx.beginPath()
    ctx.moveTo(anchorX, y(forecast.current))
    for (const p of forecast.points) ctx.lineTo(x(p.at - start), y(p.high))
    for (const p of [...forecast.points].reverse()) ctx.lineTo(x(p.at - start), y(p.low))
    ctx.closePath()
    ctx.fillStyle = colors.forecast
    ctx.globalAlpha = .16
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = colors.forecast
    ctx.lineWidth = 2
    ctx.setLineDash([5, 5])
    ctx.beginPath()
    ctx.moveTo(anchorX, y(forecast.current))
    for (const p of forecast.points) ctx.lineTo(x(p.at - start), y(p.value))
    ctx.stroke()
    ctx.restore()
  }

  const last = points.at(-1)
  const tip = last && { id: last.id, x: x(last.at - start), y: y(last.value) }
  if (tip) {
    const light = ctx.createRadialGradient(tip.x, tip.y, 2, tip.x, tip.y, 20)
    light.addColorStop(0, '#fff3b3')
    light.addColorStop(.25, '#ff813caa')
    light.addColorStop(1, '#ff561000')
    ctx.fillStyle = light
    ctx.fillRect(tip.x - 20, tip.y - 20, 40, 40)
  }

  // Actions share the trace's interpolated position, never a stored temperature.
  // Outside the measured interval, place them in the strip below the baseline.
  let cursor = 0
  for (const event of firing.entries) {
    if (event.kind === 'temperature' || event.kind === 'ignition') continue
    while (cursor < points.length && points[cursor].at < event.at) cursor++
    const before = points[cursor - 1], after = points[cursor]
    let vertical = bottom + 5
    if (after?.at === event.at) vertical = y(after.value)
    else if (before && after) {
      const ratio = (event.at - before.at) / (after.at - before.at)
      vertical = y(before.value + (after.value - before.value) * ratio)
    }
    const fallen = event.kind === 'cone' && event.value === '倒了'
    marker(ctx, event.kind, x(event.at - start), vertical, fallen ? 8 : 6, fallen)
  }
  if (ignition || otherIgnition) marker(ctx, 'ignition', x(0), bottom + 5)
  ctx.restore()
  return tip
}
