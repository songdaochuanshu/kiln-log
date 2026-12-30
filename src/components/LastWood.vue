<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { clock, lastWoodTime, type Entry } from '../lib/firing'
import { woodCycles } from '../lib/woodCycles'
import FiringGlyph from './FiringGlyph.vue'

const props = defineProps<{ entries: Entry[] }>()
const now = ref(Date.now())
const lastWood = computed(() => lastWoodTime(props.entries, now.value))
const cycles = computed(() => woodCycles(props.entries, now.value))
const previous = computed(() => cycles.value.previous)
const prediction = computed(() => cycles.value.prediction)
let timer: number

function signed(value: number) {
  return value > 0 ? '+' + value : String(value)
}

function updateTime() {
  now.value = Date.now()
}

onMounted(() => { timer = window.setInterval(updateTime, 30_000) })
onUnmounted(() => window.clearInterval(timer))
watch(() => props.entries, updateTime)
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
        <span>峰值约 {{ prediction.peak }}℃ · {{ prediction.minutesUntilWood ? '约 ' + prediction.minutesUntilWood + ' 分钟后添下一轮' : '已到常见添柴间隔' }}</span>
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
