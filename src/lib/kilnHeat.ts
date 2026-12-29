// Visual bands only. A reading cannot establish glaze maturity or kiln atmosphere.
const warmingEnd = 200
export const maturity = { low: 1220, high: 1240 }

function bandFor(value: number) {
  if (value < warmingEnd) return { name: '烘窑区', tone: '#ff875d', caption: value ? '微火暖坯' : '静坯' }
  if (value < maturity.low) return { name: '升温区', tone: '#ffb25e', caption: '焰卷飞灰' }
  if (value <= maturity.high) return { name: '成熟区', tone: '#ffe59b', caption: '灰釉流光' }
  return { name: '高于成熟区', tone: '#fff1ce', caption: '白焰映釉' }
}

export function kilnHeat(value: number, previous?: number) {
  const intensity = Math.max(0, Math.min(value / maturity.high, 1))
  const falling = previous !== undefined && value < previous
  return { ...bandFor(value), intensity, falling }
}
