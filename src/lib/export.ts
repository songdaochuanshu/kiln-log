import { clock, describe, finishEntry, labels, legacyFan, localDate, peak, type Firing } from './firing'
import { colors, curveSummary, curveTiming, drawCurve, marker } from './curve'

function filename(firing: Firing) {
  return (firing.date + '-' + firing.name).replace(/[\\/:*?"<>|]/g, '_')
}

export function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

export function csvFile(firing: Firing) {
  // Quote fields and prevent a firing name from being interpreted as a formula.
  function quote(value: string | number) {
    const safe = typeof value === 'number' ? String(value) : value.replace(/^(?=\s*[=+@-])/, "'")
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const rows = firing.entries.map(entry => [
    firing.name, firing.date, localDate(entry.at), clock(entry.at), entry.at,
    legacyFan(entry) ? describe(entry) : entry.kind === 'fan' && entry.confirmed ? '确认风机电压' : labels[entry.kind], entry.kind === 'temperature' ? entry.value : '',
    entry.kind === 'fan' && !legacyFan(entry) ? entry.value : '', entry.kind === 'damper' ? entry.value : '',
    entry.kind === 'door' ? entry.value : '', entry.kind === 'cone' ? entry.value : '',
  ].map(quote).join(','))
  rows.unshift('烧制名称,烧制日期,本地日期,本地时间,时间戳(ms),事件,温度(°C),风机电压(V),闸板,窑门,火照结果')
  return new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' })
}

export function exportCsv(firing: Firing) {
  download(csvFile(firing), filename(firing) + '.csv')
}

export async function poster(firing: Firing, other?: Firing) {
  const canvas = document.createElement('canvas')
  const rows = firing.entries.slice(-18).reverse()
  const height = 816 + rows.length * 46
  canvas.width = 1080
  canvas.height = height * 2
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  const ctx = context
  ctx.scale(2, 2)
  ctx.fillStyle = colors.background
  ctx.fillRect(0, 0, 540, height)

  function text(value: string, x: number, y: number, size: number, color = colors.damper, maxWidth = 468) {
    ctx.font = size + 'px sans-serif'
    ctx.fillStyle = color
    ctx.fillText(value, x, y, maxWidth)
  }

  text('K I L N   L O G    /    柴 烧 窑 温 录', 36, 54, 16, colors.temperature)
  text(firing.name, 36, 113, 38)
  const finish = finishEntry(firing.entries, Date.now())
  const highest = peak(firing, finish?.at)
  text(firing.date + (finish ? '   ·   驻火前峰值 ' : '   ·   峰值 ') + (highest ?? '—') + ' °C   ·   ' + firing.entries.length + ' 笔', 36, 156, 18, colors.muted)
  text(curveSummary(firing, Date.now()), 36, 183, 16, colors.muted)
  ctx.save()
  ctx.translate(24, 198)
  ctx.scale(1.2, 1.2)
  drawCurve(ctx, 410, 282, firing, other)
  ctx.restore()
  text('●  窑温', 38, 577, 17, colors.temperature)
  const kinds = ['ignition', 'wood', 'fan', 'damper', 'door'] as const
  kinds.forEach((kind, i) => {
    marker(ctx, kind, 126 + i * 82, 571, 8)
    text(kind === 'fan' ? '风机' : labels[kind], 141 + i * 82, 577, 17, colors[kind])
  })
  marker(ctx, 'cone', 46, 599, 7)
  text('火照 · 倒了时倾斜', 61, 605, 17, colors.cone)
  marker(ctx, 'finish', 254, 599, 7)
  text('驻火', 269, 605, 17, colors.finish)
  if (other) text('虚线对比  ' + other.date + '  ' + other.name, 36, 644, 16, colors.muted)
  text(curveTiming, 36, other ? 672 : 644, 16, colors.muted)
  text('点火和测温区间外的操作标在时间轴上', 36, other ? 700 : 672, 16, colors.muted)
  text(rows.length < firing.entries.length ? '最近 18 笔记录' : '事件时间线', 36, 730, 23)
  rows.forEach((entry, index) => {
    const y = 776 + index * 46
    text(localDate(entry.at) + '    ' + clock(entry.at), 36, y, 17, colors.muted)
    text(describe(entry), 300, y, 20, colors[entry.kind], 204)
  })

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(image => image ? resolve(image) : reject(new Error('PNG unavailable')), 'image/png')
  })
  return new File([blob], filename(firing) + '.png', { type: blob.type })
}
