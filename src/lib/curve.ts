import { elapsed, lastUpdate, peak, type Entry, type Firing } from './firing'

export const colors = {
  temperature: '#ff9757', fan: '#94d9c7', wood: '#ffd27f', damper: '#f7f1e5', door: '#a8c8ff',
  compare: '#a3beb8', muted: '#ccc3b2', background: '#242421', forecast: '#c4a6e8',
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

function curveStart(firing: Firing) {
  return Math.min(firing.started, firing.entries[0]?.at ?? firing.started)
}

export function marker(ctx: Context, kind: Operation, x: number, y: number, radius = 6) {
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
  const start = curveStart(firing)
  const otherStart = other ? curveStart(other) : 0
  const duration = Math.max(4000, lastUpdate(firing) - start,
    other ? lastUpdate(other) - otherStart : 0,
    forecastEnd ? forecastEnd - start : 0)
  const seconds = duration < 3600000
  const unit = seconds ? 1000 : 60000
  const intervals = width < 360 ? 3 : 4
  const span = Math.ceil(duration / (unit * intervals)) * unit * intervals
  const left = 46, right = width - 24, bottom = height - 48
  const x = (ms: number) => left + (right - left) * ms / span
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
  ctx.textAlign = 'center'
  for (let i = 0; i <= intervals; i++) {
    const ms = i * span / intervals
    ctx.fillText(elapsed(ms, seconds), x(ms), bottom + 21)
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
    if (event.kind === 'temperature') continue
    while (cursor < points.length && points[cursor].at < event.at) cursor++
    const before = points[cursor - 1], after = points[cursor]
    let vertical = bottom + 5
    if (after?.at === event.at) vertical = y(after.value)
    else if (before && after) {
      const ratio = (event.at - before.at) / (after.at - before.at)
      vertical = y(before.value + (after.value - before.value) * ratio)
    }
    marker(ctx, event.kind, x(event.at - start), vertical)
  }
  ctx.restore()
  return tip
}
