<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import RollingDigits from './RollingDigits.vue'
import CurveFlare from './CurveFlare.vue'
import { colors, curveSummary, curveTiming, drawCurve, type ChartForecast } from '../lib/curve'
import { finishEntry, latest, peak, type Firing } from '../lib/firing'
import ExportActions from './ExportActions.vue'

const props = defineProps<{
  firing: Firing; recordedId?: string; others: Firing[]; busy: boolean
  now: number; recording: boolean
  forecast?: ChartForecast; forecastSource?: string
}>()
const emit = defineEmits<{ error: [message: string] }>()
const canvas = ref<HTMLCanvasElement>()
const tip = ref<ReturnType<typeof drawCurve>>()
const comparison = ref('')
const available = computed(() => props.others.filter(f => latest(f, 'temperature')))
const other = computed(() => available.value.find(f => f.id === comparison.value))
const finish = computed(() => finishEntry(props.firing.entries, props.now))
const highest = computed(() => peak(props.firing, finish.value?.at))
const peakLabel = computed(() => finish.value ? '驻火前峰值' : '峰值')
const timing = computed(() => curveSummary(props.firing, props.now, props.recording))
const comparisonTiming = computed(() => other.value && curveSummary(other.value, props.now))
let observer: ResizeObserver

function draw() {
  const el = canvas.value
  if (!el || !el.clientWidth || !el.clientHeight) return
  const ctx = el.getContext('2d')
  if (!ctx) return
  const ratio = Math.min(devicePixelRatio || 1, 2)
  el.width = el.clientWidth * ratio
  el.height = el.clientHeight * ratio
  ctx.scale(ratio, ratio)
  tip.value = drawCurve(ctx, el.clientWidth, el.clientHeight, props.firing, other.value, props.forecast)
}

onMounted(() => {
  observer = new ResizeObserver(draw)
  if (canvas.value) observer.observe(canvas.value)
})
onUnmounted(() => observer.disconnect())
watch([() => props.firing, other, () => props.forecast], draw, { flush: 'post' })
</script>

<template>
  <section>
    <div class="row">
      <h2>温度曲线</h2>
      <span class="peak" role="img" :aria-label="highest === undefined ? '暂无' + peakLabel : peakLabel + ' ' + highest + ' 摄氏度'">
        {{ peakLabel }} <RollingDigits :digits="String(highest ?? '—')" /> °C
      </span>
    </div>
    <small class="timing">{{ timing }}</small>
    <select v-if="available.length" v-model="comparison" aria-label="对比历史烧制">
      <option value="">叠加历史曲线…</option>
      <option v-for="f in available" :key="f.id" :value="f.id">{{ f.date }} · {{ f.name }}</option>
    </select>
    <div class="chart" :style="{ backgroundColor: colors.background }">
      <div class="plot">
        <canvas ref="canvas" role="img" aria-label="窑温随钟点和经过时间的变化，详细记录见事件时间线"></canvas>
        <CurveFlare v-if="tip && tip.id === recordedId" :key="tip.id" :style="{ left: tip.x + 'px', top: tip.y + 'px' }" />
        <p v-if="!latest(firing, 'temperature') && !other">
          {{ firing.entries.length ? '已标出操作，等待首次测温' : '记下两次窑温后，测点会连成曲线' }}
        </p>
      </div>
      <div class="legend">
        <span :style="{ color: colors.temperature }">● 窑温</span>
        <span :style="{ color: colors.ignition }">⚑ 点火</span>
        <span :style="{ color: colors.wood }">▲ 添柴</span>
        <span :style="{ color: colors.fan }">■ 风机</span>
        <span :style="{ color: colors.damper }">◆ 闸板</span>
        <span :style="{ color: colors.door }">○ 窑门</span>
        <span :style="{ color: colors.cone }">▲ 火照 · 倒了时倾斜</span>
        <span :style="{ color: colors.finish }">◉ 驻火</span>
        <span v-if="other" :style="{ color: colors.compare }">┄ 历史</span>
        <span v-if="forecast" :style="{ color: colors.forecast }">┄ {{ forecastSource }}预测</span>
      </div>
    </div>
    <small v-if="comparisonTiming" class="timing">对比 {{ comparisonTiming }} · 按经过时间对齐</small>
    <small>{{ curveTiming }} 点火和测温区间外的操作标在时间轴上。</small>
    <ExportActions :firing="firing" :other="other" :busy="busy" @error="emit('error', $event)" />
  </section>
</template>

<style scoped>
select { margin-top: 18px; }
.peak { color: var(--ember); font-size: 14px; }
.peak .wheels { font: bold 21px/1.1 var(--meter); }
.timing { display: block; margin-top: 5px; }
.chart { padding: 14px 8px; margin: 16px 0 10px; overflow: hidden; border-radius: 3px; color: #ded7c6; }
.plot { position: relative; }
canvas { display: block; width: 100%; height: clamp(230px, 32vw, 350px); }
p {
  position: absolute; inset: 0; margin: auto; width: fit-content; height: fit-content;
  background: var(--coal); max-width: 70%; text-align: center; line-height: 1.6; padding: 8px 14px;
}
.legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 12px; font-size: 13px; margin-top: 16px; }
</style>
