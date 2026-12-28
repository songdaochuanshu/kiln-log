<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ChartSpline } from 'lucide-vue-next'
import { drawCurve } from '../lib/curve'
import { latest, peak, type Firing } from '../lib/firing'
import ExportActions from './ExportActions.vue'

const props = defineProps<{ firing: Firing; others: Firing[]; busy: boolean }>()
const emit = defineEmits<{ error: [message: string] }>()
const canvas = ref<HTMLCanvasElement>()
const comparison = ref('')
const available = computed(() => props.others.filter(f => latest(f, 'temperature')))
const other = computed(() => available.value.find(f => f.id === comparison.value))
const highest = computed(() => peak(props.firing))
let observer: ResizeObserver

function draw() {
  const el = canvas.value
  if (!el || !el.clientWidth || !el.clientHeight) return
  const ctx = el.getContext('2d')
  if (!ctx) return
  const ratio = Math.min(devicePixelRatio || 1, 3)
  el.width = el.clientWidth * ratio
  el.height = el.clientHeight * ratio
  ctx.scale(ratio, ratio)
  drawCurve(ctx, el.clientWidth, el.clientHeight, props.firing, other.value)
}

onMounted(() => {
  observer = new ResizeObserver(draw)
  if (canvas.value) observer.observe(canvas.value)
})
onUnmounted(() => observer.disconnect())
watch([() => props.firing, other], draw, { flush: 'post' })
</script>

<template>
  <section>
    <div class="row">
      <h2><ChartSpline /> 温度曲线</h2>
      <small>峰值 {{ highest ?? '—' }} °C</small>
    </div>
    <select v-if="available.length" v-model="comparison" aria-label="对比历史烧制">
      <option value="">叠加历史曲线…</option>
      <option v-for="f in available" :key="f.id" :value="f.id">{{ f.date }} · {{ f.name }}</option>
    </select>
    <div class="plot">
      <canvas ref="canvas" role="img" aria-label="窑温随经过时间的变化，详细记录见事件时间线"></canvas>
      <p v-if="highest === undefined && !other">
        {{ firing.entries.length ? '已标出操作，等待首次测温' : '记下两次窑温后，测点会连成曲线' }}
      </p>
    </div>
    <div class="legend">
      <span class="temperature">● 窑温</span><span class="wood">▲ 添柴</span>
      <span class="fan">■ 风机</span><span class="damper">◆ 闸板</span>
      <span v-if="other">┄ 历史</span>
    </div>
    <small>从新建时或更早的首笔记录起计时。测温区间外的操作标在时间轴上。</small>
    <ExportActions :firing="firing" :other="other" :busy="busy" @error="emit('error', $event)" />
  </section>
</template>

<style scoped>
select { margin-top: 18px; }
.plot { position: relative; margin: 20px 0; }
canvas { display: block; width: 100%; height: clamp(230px, 32vw, 350px); }
p {
  position: absolute; inset: 0; margin: auto; width: fit-content; height: fit-content;
  background: var(--bg); max-width: 70%; text-align: center; line-height: 1.6; padding: 8px 14px; color: var(--muted);
}
.legend { display: flex; flex-wrap: wrap; gap: 12px; font-size: 14px; margin-bottom: 10px; color: var(--muted); }
</style>
