<script setup lang="ts">
import { computed } from 'vue'
import type { Firing } from '../lib/firing'
import { verifyForecasts } from '../lib/forecastVerification'

const props = defineProps<{ firing: Firing; now: number }>()
const summary = computed(() => verifyForecasts(props.firing.forecastSnapshots ?? [], props.firing.entries, props.now))
const latest = computed(() => summary.value.latest)
const calibration = computed(() => props.firing.calibrations?.at(-1))
const calibrationOffset = computed(() => {
  const samples = (props.firing.calibrations ?? []).slice(-12)
  if (!samples.length) return 0
  let weight = 0, sum = 0
  samples.forEach((sample, index) => { const w = index + 1; weight += w; sum += w * (sample.actual - sample.predicted) })
  return Math.max(-30, Math.min(30, sum / weight))
})

function deviation(value: number) {
  const rounded = Math.round(value * 10) / 10
  return (rounded > 0 ? '+' : '') + rounded + '℃'
}
</script>

<template>
  <section class="verification" aria-label="预测校验">
    <h2>预测校验</h2>
    <p v-if="latest">
      {{ latest.snapshot.source }} {{ latest.point.minutes }} 分钟预测 {{ latest.point.low }}～{{ latest.point.high }}℃，
      实际 {{ latest.actual }}℃，<strong>{{ latest.hit ? '命中' : '未命中' }}</strong>，
      差中值 {{ deviation(latest.error) }}
    </p>
    <p v-else-if="summary.waitingMinutes !== undefined">校验中，还差 {{ summary.waitingMinutes }} 分钟</p>
    <p v-else-if="firing.forecastSnapshots?.length">到期点附近没有测温，暂无法校验。</p>
    <p v-else>还没有预测快照。</p>
    <p v-if="calibration">
      上次记录：预测 {{ calibration.predicted }}℃，实际 {{ calibration.actual }}℃，
      差 {{ deviation(calibration.actual - calibration.predicted) }}（{{ calibration.used ? '用了预测' : '没用预测' }}），
      已自动修正 {{ deviation(calibrationOffset) }}
    </p>
    <p v-if="summary.count" class="totals">
      本场校验 {{ summary.count }} 次 · 命中率 {{ Math.round(summary.hits * 100 / summary.count) }}% · 平均偏差 {{ deviation(summary.averageError) }}
    </p>
  </section>
</template>

<style scoped>
.verification {
  margin: 10px 0 14px; padding: 10px 12px; background: var(--celadon); color: var(--glaze);
  border-radius: 4px 3px 5px 3px; line-height: 1.55;
}
h2 { margin: 0; font-size: 16px; }
p { margin: 4px 0 0; font-size: 14px; }
strong { white-space: nowrap; }
.totals { color: var(--ink); }
</style>
