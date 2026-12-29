<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import RollingDigits from './RollingDigits.vue'
import CurveFlare from './CurveFlare.vue'
import KilnWitness from './KilnWitness.vue'
import { colors, drawCurve } from '../lib/curve'
import { latest, peak, type Firing } from '../lib/firing'
import { kilnHeat, maturity } from '../lib/kilnHeat'
import ExportActions from './ExportActions.vue'

const props = defineProps<{ firing: Firing; recordedId?: string; others: Firing[]; busy: boolean }>()
const emit = defineEmits<{ error: [message: string] }>()
const canvas = ref<HTMLCanvasElement>()
const plot = shallowRef<ReturnType<typeof drawCurve>>()
const tip = computed(() => plot.value?.tip)
const points = computed(() => plot.value?.points ?? [])
const selected = ref<number>()
const index = computed(() => selected.value ?? points.value.length - 1)
const reading = computed(() => points.value[index.value])
const last = computed(() => index.value === points.value.length - 1)
const heat = computed(() => reading.value && kilnHeat(reading.value.value, points.value[index.value - 1]?.value))
const position = computed(() => {
  const scale = plot.value
  const point = reading.value
  if (!scale || !point) return
  const y = scale.y(point.value)
  return { transform: `translate(${scale.timeX(point.at)}px, ${y}px)`, '--depth': scale.bottom - y + 'px' }
})
const band = computed(() => {
  const scale = plot.value
  if (!scale || !reading.value || scale.top < maturity.high) return
  const top = scale.y(maturity.high)
  return { left: scale.left + 'px', width: scale.right - scale.left + 'px',
    top: top + 'px', height: scale.y(maturity.low) - top + 'px' }
})
const comparison = ref('')
const available = computed(() => props.others.filter(f => latest(f, 'temperature')))
const other = computed(() => available.value.find(f => f.id === comparison.value))
const highest = computed(() => peak(props.firing))
let observer: ResizeObserver

function pick(event: MouseEvent) {
  const scale = plot.value
  if (!scale || scale.points.length < 2) return
  // Only measured points in this firing participate, including coincident timestamps.
  let distance = Infinity
  let nearest = 0
  scale.points.forEach((point, i) => {
    const dx = scale.timeX(point.at) - event.offsetX
    const dy = scale.y(point.value) - event.offsetY
    const d = dx * dx + dy * dy
    if (d <= distance) {
      distance = d
      nearest = i
    }
  })
  selected.value = nearest
}

function draw() {
  const el = canvas.value
  if (!el || !el.clientWidth || !el.clientHeight) return
  const ctx = el.getContext('2d')
  if (!ctx) return
  const ratio = Math.min(devicePixelRatio || 1, 2)
  el.width = el.clientWidth * ratio
  el.height = el.clientHeight * ratio
  ctx.scale(ratio, ratio)
  plot.value = drawCurve(ctx, el.clientWidth, el.clientHeight, props.firing, other.value)
}

onMounted(() => {
  observer = new ResizeObserver(draw)
  if (canvas.value) observer.observe(canvas.value)
})
onUnmounted(() => observer.disconnect())
watch(() => props.firing, () => { selected.value = undefined })
watch([() => props.firing, other], draw, { flush: 'post' })
</script>

<template>
  <section>
    <div class="row">
      <h2>温度曲线</h2>
      <span class="peak" role="img" :aria-label="highest === undefined ? '暂无峰值' : '峰值 ' + highest + ' 摄氏度'">
        峰值 <RollingDigits :digits="String(highest ?? '—')" /> °C
      </span>
    </div>
    <select v-if="available.length" v-model="comparison" aria-label="对比历史烧制">
      <option value="">叠加历史曲线…</option>
      <option v-for="f in available" :key="f.id" :value="f.id">{{ f.date }} · {{ f.name }}</option>
    </select>
    <div class="chart" :style="{ backgroundColor: colors.background, '--fire': heat?.tone }">
      <KilnWitness v-if="reading && heat" :reading="reading" :heat="heat" :date="firing.date" :last="last" />
      <div v-if="points.length > 1" class="browse">
        <button type="button" aria-label="上一个测温点" :disabled="index <= 0" @click="selected = index - 1">
          <ChevronLeft :size="20" />
        </button>
        <button type="button" class="latest" :disabled="last" @click="selected = undefined">
          {{ index + 1 }} / {{ points.length }} · {{ last ? '点曲线看火照' : '回到末次' }}
        </button>
        <button type="button" aria-label="下一个测温点" :disabled="last" @click="selected = index + 1">
          <ChevronRight :size="20" />
        </button>
      </div>
      <div class="plot">
        <div v-if="band" class="band" aria-hidden="true" :style="band"></div>
        <div v-if="position && heat" class="light" aria-hidden="true" :style="[position, { opacity: heat.intensity }]"></div>
        <canvas ref="canvas" role="img" :class="{ movable: points.length > 1 }" @click="pick"
          aria-label="窑温随经过时间的变化，详细记录见事件时间线"></canvas>
        <div v-if="position" class="cursor" aria-hidden="true" :style="position"></div>
        <CurveFlare v-if="tip && tip.id === recordedId" :key="tip.id" :style="{ left: tip.x + 'px', top: tip.y + 'px' }" />
        <p v-if="highest === undefined && !other">
          {{ firing.entries.length ? '已标出操作，等待首次测温' : '记下两次窑温后，测点会连成曲线' }}
        </p>
      </div>
      <div class="legend">
        <span :style="{ color: colors.temperature }">● 窑温</span>
        <span :style="{ color: colors.wood }">▲ 添柴</span>
        <span :style="{ color: colors.fan }">■ 风机</span>
        <span :style="{ color: colors.damper }">◆ 闸板</span>
        <span v-if="other" :style="{ color: colors.compare }">┄ 历史</span>
        <span v-if="reading" :class="{ zone: band }">成熟区 {{ maturity.low }}–{{ maturity.high }} °C</span>
      </div>
    </div>
    <small>从新建时或更早的首笔记录起计时。测温区间外的操作标在时间轴上。</small>
    <ExportActions :firing="firing" :other="other" :busy="busy" @error="emit('error', $event)" />
  </section>
</template>

<style scoped>
select { margin-top: 18px; }
.peak { color: var(--ember); font-size: 14px; }
.peak .wheels { font: bold 21px/1.1 var(--meter); }
.chart { padding: 14px 8px; margin: 16px 0 10px; overflow: hidden; border-radius: 3px; color: #ded7c6; }
.browse { display: flex; gap: 6px; margin: 0 4px 10px; }
.browse button { min-height: 44px; padding: 4px; background: none; border-color: #766550; color: var(--fire); }
.browse button:focus-visible { outline-color: var(--fire); }
.browse .latest { min-width: 0; flex: 1; font-size: 13px; white-space: normal; overflow-wrap: anywhere; }
.latest:disabled { border-color: transparent; color: #ded7c6; opacity: 1; }
.plot { position: relative; overflow: hidden; }
canvas { position: relative; display: block; width: 100%; height: clamp(230px, 32vw, 350px); }
.movable { cursor: crosshair; touch-action: manipulation; }
.band, .light, .cursor { position: absolute; left: 0; top: 0; pointer-events: none; }
.band { background: #ffda7754; }
.zone::before { content: ''; display: inline-block; width: 14px; border-top: 4px solid #ad9358; vertical-align: middle; margin-right: 5px; }
.light {
  width: 320px; height: 200px; margin: -100px 0 0 -160px;
  background: radial-gradient(ellipse closest-side, #b3461670, transparent);
}
.cursor { height: var(--depth); border-left: 1px dashed var(--fire); }
.cursor::before {
  content: ''; position: absolute; width: 18px; height: 18px; border: 1px solid var(--fire);
  border-radius: 50%; top: -10px; left: -11px;
}
@media (prefers-reduced-motion: no-preference) {
  .light { transition: opacity .35s, transform .28s ease-out; }
}
p {
  position: absolute; inset: 0; margin: auto; width: fit-content; height: fit-content;
  background: var(--coal); max-width: 70%; text-align: center; line-height: 1.6; padding: 8px 14px;
}
.legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 12px; font-size: 13px; margin-top: 16px; }
</style>
