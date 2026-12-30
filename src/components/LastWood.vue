<script setup lang="ts">
import { computed } from 'vue'
import { clock, type lastWoodTime } from '../lib/firing'
import type { WoodCycles } from '../lib/woodCycles'
import FiringGlyph from './FiringGlyph.vue'

const props = defineProps<{ lastWood: ReturnType<typeof lastWoodTime>; cycles: WoodCycles; stallMinutes?: number; stallTemperature?: number }>()
const previous = computed(() => props.cycles.previous)
const prediction = computed(() => props.cycles.prediction)

function signed(value: number) {
  return value > 0 ? '+' + value : String(value)
}

</script>

<template>
  <div class="wood-summary">
    <p class="last-wood">
      <FiringGlyph kind="wood" aria-hidden="true" />
      <template v-if="lastWood">
        <strong>上次添柴 <time :datetime="new Date(lastWood.at).toISOString()">{{ clock(lastWood.at).slice(0, 5) }}</time></strong>
        <span>· {{ lastWood.minutesAgo }} 分钟前</span>
      </template>
      <strong v-else>还没记添柴</strong>
    </p>
    <p v-if="!cycles.enoughWood" class="cycle">再记一轮添柴就能算</p>
    <template v-else>
      <p v-if="previous" class="cycle previous">
        <strong>上轮添柴 {{ clock(previous.startAt).slice(0, 5) }}→{{ clock(previous.endAt).slice(0, 5) }}</strong>
        <span>净升 {{ signed(previous.gain) }}℃ · {{ Math.round(previous.minutes) }} 分钟（最低 {{ previous.lowest }}℃）</span>
      </p>
      <p v-else class="cycle">上轮测温不足，暂无法计算</p>
      <p v-if="prediction" class="cycle prediction">
        <strong>本轮预计净升 {{ signed(prediction.gainLow) }}～{{ signed(prediction.gainHigh) }}℃</strong>
        <span v-if="stallMinutes !== undefined">峰值约 {{ stallTemperature }}℃ · {{ stallMinutes ? '约 ' + stallMinutes + ' 分钟后升不动，该添柴' : '已经升不动了，该添柴' }}</span>
        <span v-else>峰值约 {{ prediction.peak }}℃ · {{ prediction.minutesUntilWood ? '约 ' + prediction.minutesUntilWood + ' 分钟后添下一轮' : '已到常见添柴间隔' }}</span>
      </p>
    </template>
  </div>
</template>

<style scoped>
.wood-summary {
  padding: 9px 12px; margin: 0 0 10px;
  background: var(--clay) var(--grain); color: var(--ink); border-left: 3px solid var(--ember);
  border-radius: 4px 3px 5px 3px; line-height: 1.5;
}
.last-wood { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 8px; margin: 0; }
.last-wood svg { flex: none; color: var(--ember); }
.cycle { display: flex; flex-wrap: wrap; gap: 0 8px; margin: 4px 0 0; font-size: 14px; color: var(--muted); }
.cycle strong { color: var(--ink); }
time { font-family: var(--meter); }
</style>
