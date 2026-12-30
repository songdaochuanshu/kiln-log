<script setup lang="ts">
import { computed } from 'vue'
import { Sparkles } from 'lucide-vue-next'
import { clock } from '../lib/firing'
import type { Forecast } from '../lib/forecast'
import type { AiForecast, AiState } from '../useForecast'

const props = defineProps<{
  local?: Forecast
  ai?: AiForecast
  aiState: AiState
  aiUpdatedAt?: number
  aiError?: string
}>()

const agnes = computed(() => props.aiState === 'ready' ? props.ai : undefined)
const points = computed(() => props.local?.points ?? [])
const main = computed(() => points.value.find(p => p.minutes === 15))
const secondary = computed(() => points.value.filter(point => point.minutes !== 15))
const forecastAnchor = computed(() => props.local?.stale ? props.local.anchorAt : undefined)
const operation = computed(() => {
  const kind = agnes.value?.possibleMissing
  if (kind === 'wood') return '添柴'
  if (kind === 'fan') return '风机'
  if (kind === 'damper') return '闸板'
})
const unavailable = computed(() => {
  if (props.aiState === 'offline') return '当前离线'
  if (props.aiState === 'error') return 'AI 解读暂不可用' + (props.aiError ? '（' + props.aiError + '）' : '')
  return ''
})

function etaText(target: number) {
  const localTarget = props.local?.targets.find(t => t.value === target)
  if (localTarget?.reached) return '已达到'
  const minutes = localTarget?.minutes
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
  else if (local.gapMinutes > 0) parts.push('上次测温 ' + local.gapMinutes + ' 分钟前')
  return parts.join(' · ')
})
</script>

<template>
  <section class="forecast" aria-label="窑温预测">
    <div class="head">
      <h2><Sparkles :size="19" /> 窑温预测</h2>
      <span class="chip" role="status">
        <template v-if="aiState === 'loading'">AI 分析中…</template>
        <template v-else-if="local?.unsettled">{{ local.unsettledReason }} · 趋势未稳</template>
        <template v-else-if="aiState === 'ready' && aiUpdatedAt">{{ clock(aiUpdatedAt) }} 更新</template>
        <template v-else-if="local?.stale">历史记录</template>
        <template v-else>记录变更时更新</template>
      </span>
    </div>

    <div class="main" aria-live="polite">
      <p v-if="main" class="main-label">
        15 分钟后<template v-if="forecastAnchor !== undefined">（从 {{ clock(forecastAnchor) }} 起）</template>
      </p>
      <strong v-if="main" class="main-range">{{ main.low }}–{{ main.high }}<span>℃</span></strong>
    </div>

    <p v-if="!local || local.status === 'need-temperature'" class="hint">
      记录窑温和操作后，本机更新预测。
    </p>
    <p v-else-if="local.status === 'need-second-reading'" class="hint">
      最近一次测温 {{ local.lastReadingValue }}°C。
      本机模型需要间隔几分钟的两次测温才能估算趋势。
    </p>
    <template v-else>
      <div v-if="secondary.length" class="points">
        <div v-for="point in secondary" :key="point.minutes">
          <small>{{ point.minutes }} 分钟后</small>
          <b>{{ point.low }}–{{ point.high }}°</b>
        </div>
      </div>
      <p class="line">
        基准温度约 {{ local.current }}°C · 当前趋势 {{ local.ratePer10 }}°C/10分钟
      </p>
      <p class="line">
        到 1220°C {{ etaText(1220) }} · 到 1240°C {{ etaText(1240) }}
      </p>

      <small class="basis">
        本机模型 · 信心{{ local.confidence }} · {{ basis }}。停火以火照为准。

      </small>
    </template>
    <p v-if="agnes?.advice" class="advice">{{ agnes.provider === 'gemini' ? 'Gemini' : 'Agnes' }} · {{ agnes.advice }}</p>
    <p v-if="operation" class="advice">可能漏记{{ operation }}，请核对时间线。</p>
    <small v-if="unavailable" class="basis">{{ unavailable }}。</small>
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
.main { display: grid; gap: 4px; margin: 14px 0 6px; }
.main-label, .wood-history { display: flex; flex-wrap: wrap; gap: 2px 5px; align-items: baseline; margin: 0; }
.main-label { color: #ffd9ae; font-size: 16px; }
.main-range { font: bold 40px/1.1 var(--meter); color: #ffb37a; letter-spacing: .01em; }
.main-range span { font-size: 20px; margin-left: 2px; }
.wood-fallback, .wood-history { color: #cbbfa5; font-size: 14px; margin: 0; }
.points {
  display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px;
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
@media (max-width: 380px) {
  .main-range { font-size: 34px; }
  .points b { font-size: 15px; }
  .chip { font-size: 11px; padding-inline: 8px; }
}
</style>
