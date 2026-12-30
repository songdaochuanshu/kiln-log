<script setup lang="ts">
import { computed } from 'vue'
import { Sparkles } from 'lucide-vue-next'
import { clock, type lastWoodTime } from '../lib/firing'
import { curveClock } from '../lib/curve'
import type { Forecast } from '../lib/forecast'
import type { WoodCycles } from '../lib/woodCycles'
import type { AiForecast, AiState } from '../useForecast'

const props = defineProps<{
  local?: Forecast
  ai?: AiForecast
  aiState: AiState
  aiUpdatedAt?: number
  aiError?: string
  lastWood: ReturnType<typeof lastWoodTime>
  woodPrediction?: WoodCycles['prediction']
}>()

const agnes = computed(() => props.aiState === 'ready' ? props.ai : undefined)
const points = computed(() => agnes.value?.points ?? props.local?.points ?? [])
const main = computed(() => points.value.find(p => p.minutes === 15))
const unavailable = computed(() => {
  if (props.aiState === 'offline') return '当前离线'
  if (props.aiState === 'error') return 'Agnes 预测暂不可用' + (props.aiError ? '（' + props.aiError + '）' : '')
  return ''
})

function etaText(target: number) {
  const aiEta = target === 1220 ? agnes.value?.eta1220 : agnes.value?.eta1240
  const localTarget = props.local?.targets.find(t => t.value === target)
  if (agnes.value ? aiEta === 0 : localTarget?.reached) return '已达到'
  const minutes = agnes.value ? aiEta : localTarget?.minutes
  if (minutes === null || minutes === undefined) return '暂无法估算'
  if (minutes < 60) return '约 ' + minutes + ' 分钟'
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return '约 ' + hours + ' 小时' + (rest ? ' ' + rest + ' 分钟' : '')
}

const basis = computed(() => {
  const local = props.local
  if (!local) return ''
  if (local.status !== 'ready') return '近期测温不足，趋势不确定'
  const parts = ['基于最近 ' + local.readingsUsed + ' 次测温']
  if (local.historySegments) parts.push('参考历次同温段 ' + local.historySegments + ' 段')
  if (local.stale) parts.push('按最后记录推算')
  else if (!agnes.value && local.gapMinutes > 0) parts.push('上次测温 ' + local.gapMinutes + ' 分钟前')
  return parts.join(' · ')
})
</script>

<template>
  <section class="forecast" aria-label="AI 温度预测">
    <div class="head">
      <h2><Sparkles :size="19" /> AI 温度预测</h2>
      <span class="chip" role="status">
        <template v-if="aiState === 'loading'">Agnes 预测中…</template>
        <template v-else-if="local?.unsettled">{{ local.unsettledReason }} · 趋势未稳</template>
        <template v-else-if="aiState === 'ready' && aiUpdatedAt">{{ clock(aiUpdatedAt) }} 更新</template>
        <template v-else-if="local?.stale">历史记录</template>
        <template v-else>记录变更时更新</template>
      </span>
    </div>

    <p v-if="!local || local.status === 'need-temperature'" class="hint">
      记下第一次温度后，Agnes 就能开始预测；之后添柴、调风机、动闸板或窑门，每记一笔都会重新预测。
    </p>
    <p v-else-if="!agnes && local.status === 'need-second-reading'" class="hint">
      最近一次测温 {{ local.lastReadingValue }}°C。<template v-if="unavailable">{{ unavailable }}。</template>
      本机模型需要间隔几分钟的两次测温才能估算趋势。
    </p>
    <template v-else>
      <p class="main" aria-live="polite">
        <small>15 分钟后<template v-if="agnes || local.stale">（从 {{ clock(agnes?.anchorAt ?? local.anchorAt) }} 起）</template></small>
        <strong v-if="main">{{ main.low }}–{{ main.high }}<span>°C</span></strong>
      </p>
      <div class="points">
        <div v-for="point in points" :key="point.minutes">
          <small>{{ point.minutes }} 分钟后</small>
          <b>{{ point.low }}–{{ point.high }}°</b>
        </div>
      </div>
      <p v-if="!agnes" class="line">
        基准温度约 {{ local.current }}°C · 近期趋势 {{ local.ratePer10 }}°C/10分钟
      </p>
      <p class="line">
        到 1220°C {{ etaText(1220) }} · 到 1240°C {{ etaText(1240) }}
      </p>
      <p v-if="agnes?.advice" class="advice">{{ agnes.advice }}</p>
      <small class="basis">
        {{ agnes ? 'Agnes' : '本机模型' }}预测 · 信心{{ agnes?.confidence ?? local.confidence }} · {{ basis }}。停火以火照为准。
        <template v-if="unavailable">{{ unavailable }}，当前显示本机模型。</template>
      </small>
    </template>
    <div class="wood-timing">
      <p v-if="lastWood">上次添柴 {{ clock(lastWood.at).slice(0, 5) }} · {{ lastWood.minutesAgo }} 分钟前</p>
      <p v-else>还没记添柴</p>
      <p v-if="lastWood && woodPrediction">
        <strong>预计 {{ curveClock(lastWood.at, woodPrediction.nextWoodAt) }} 前后添下一轮</strong>，
        {{ woodPrediction.minutesUntilWood ? '还剩约 ' + woodPrediction.minutesUntilWood + ' 分钟' : '已到预计时刻' }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.forecast {
  margin-top: 4px;
  padding: 18px 16px 14px;
  border-radius: 4px 3px 5px 3px;
  background: var(--coal) var(--grain);
  color: #f2ead9;
}
.head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 10px; }
.head h2 { margin: 0; color: #f2ead9; font-size: 19px; }
.head h2 svg { color: #ffb37a; }
.chip {
  max-width: 100%; padding: 4px 10px; border: 1px solid #6b6250; border-radius: 999px;
  color: #ffd9ae; font-size: 12px;
}
.hint { margin: 12px 0 4px; line-height: 1.7; color: #ded7c6; font-size: 15px; }
.main { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; margin: 14px 0 4px; }
.main small { color: #cbbfa5; font-size: 14px; }
.main strong { font: bold 40px/1.1 var(--meter); color: #ffb37a; letter-spacing: .01em; }
.main strong span { font-size: 20px; margin-left: 2px; }
.points {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px;
  margin: 12px 0; padding: 12px 0; border-block: 1px solid #4a463c;
}
.points div { display: grid; gap: 3px; text-align: center; }
.points small { color: #cbbfa5; }
.points b { font: bold clamp(12px, 4vw, 17px) var(--meter); color: #f2ead9; overflow-wrap: anywhere; }
.line { margin: 6px 0; font-size: 15px; line-height: 1.6; }
.advice {
  margin: 12px 0 8px; padding-left: 12px; border-left: 3px solid #ffb37a;
  font-size: 16px; line-height: 1.65; color: #ffe3c2;
}
.basis { display: block; margin-top: 10px; color: #a99e86; line-height: 1.6; }
.wood-timing { margin-top: 12px; padding-top: 8px; border-top: 1px solid #4a463c; line-height: 1.6; font-size: 14px; }
.wood-timing p { margin: 2px 0; }
.wood-timing strong { color: #ffb37a; }
@media (max-width: 380px) {
  .main strong { font-size: 34px; }
  .points b { font-size: 15px; }
  .chip { font-size: 11px; padding-inline: 8px; }
}
</style>
