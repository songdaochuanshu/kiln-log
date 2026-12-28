import { elapsed, lastUpdate, peak, type Entry, type Firing } from './firing'

export const colors = {
  temperature: '#ff8144', fan: '#8accc6', wood: '#ffd27f', damper: '#ece1ce',
  compare: '#aaa39a', muted: '#b7ad9f', background: '#171614',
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
  } else {
    if (kind === 'damper') ctx.rotate(Math.PI / 4)
    ctx.rect(-radius + 1, -radius + 1, 2 * radius - 2, 2 * radius - 2)
  }
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

export function drawCurve(ctx: Context, width: number, height: number, firing: Firing, other?: Firing) {
  const points = readings(firing)
  const reference = other ? readings(other) : []
  const maximum = Math.max(peak(firing) ?? 0, other ? peak(other) ?? 0 : 0)
  const top = maximum === 0 ? 1200 : Math.ceil(maximum / 200) * 200
  const start = curveStart(firing)
  const otherStart = other ? curveStart(other) : 0
  const duration = Math.max(4000, lastUpdate(firing) - start,
    other ? lastUpdate(other) - otherStart : 0)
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
  ctx.strokeStyle = '#3d3933'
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
    if (comparison) ctx.setLineDash([6, 5])
    ctx.beginPath()
    for (const p of series) ctx.lineTo(x(p.at - start), y(p.value))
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
}
