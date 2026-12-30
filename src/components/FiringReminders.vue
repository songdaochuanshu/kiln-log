<script setup lang="ts">
import { computed, watch } from 'vue'
import { Bell } from 'lucide-vue-next'
import type { Firing } from '../lib/firing'
import type { Forecast } from '../lib/forecast'
import { nextTemperatureNode, type NodeReminder, type StokeReminder } from '../lib/reminders'

const props = defineProps<{ firing: Firing; forecast?: Forecast; reminders: NodeReminder[]; stoke?: StokeReminder }>()
const emit = defineEmits<{ dismiss: [] }>()
const next = computed(() => nextTemperatureNode(props.firing, props.forecast))

function comparisonTime(ms: number) {
  const seconds = Math.round(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return [minutes ? minutes + ' 分钟' : '', rest ? rest + ' 秒' : ''].filter(Boolean).join(' ')
}

watch([() => props.reminders.length, () => props.stoke], ([count, stoke], [previousCount, previousStoke]) => {
  if (count <= previousCount && (!stoke || stoke === previousStoke)) return
  try { navigator.vibrate?.(160) } catch { /* The banner is available on its own. */ }
})
</script>

<template>
  <div v-if="reminders.length || stoke" class="arrival">
    <div class="notice" role="alert">
      <Bell :size="20" aria-hidden="true" />
      <ul>
        <li v-for="reminder in reminders" :key="reminder.temperature">
          到 <strong>{{ reminder.temperature }}℃</strong> 了：{{ reminder.actions.join('，') }}
        </li>
        <li v-if="stoke">
          <strong>温度没升，该添柴了</strong>
          <span class="comparison">{{ stoke.temperature }}℃，{{ comparisonTime(stoke.comparisonMs) }}前 {{ stoke.previousTemperature }}℃</span>
        </li>
      </ul>
    </div>
    <button type="button" @click="emit('dismiss')">知道了</button>
  </div>
  <p v-if="next" class="next">
    <strong>下一个节点 {{ next.temperature }}℃</strong>
    <span>{{ next.actions.join('，') }}</span>
    <span v-if="next.minutes !== undefined" class="eta">
      {{ next.minutes === 0 ? '本机预计已到' : '约 ' + next.minutes + ' 分钟后' }}
    </span>
  </p>
</template>

<style scoped>
.arrival, .next { margin: 10px 0 0; padding: 10px 12px; border-radius: 4px 3px 5px 3px; line-height: 1.5; }
.arrival {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px;
  background: var(--ember) var(--grain); color: #fffaf0;
}
.notice { display: flex; align-items: flex-start; flex: 1 1 180px; gap: 8px; }
.notice svg { flex: none; margin-top: 2px; }
ul { margin: 0; padding: 0; list-style: none; }
li + li { margin-top: 4px; }
.comparison { display: block; font-size: 14px; }
button { min-height: 44px; margin-left: auto; padding: 4px 9px; background: #fffaf0; color: #823910; }
.next { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; background: var(--celadon); color: var(--glaze); }
.eta { font: 600 14px var(--meter); }
</style>
