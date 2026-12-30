<script setup lang="ts">
import { computed, watch } from 'vue'
import { Bell } from 'lucide-vue-next'
import { clock, type Firing } from '../lib/firing'
import type { Forecast } from '../lib/forecast'
import type { WoodCycles } from '../lib/woodCycles'
import { nextTemperatureNode, type MissedWoodReminder, type NodeReminder, type StokeReminder } from '../lib/reminders'

const props = defineProps<{
  firing: Firing; forecast?: Forecast; reminders: NodeReminder[]; stoke?: StokeReminder
  missedWood?: MissedWoodReminder; busy: boolean; woodPrediction?: WoodCycles['prediction']
}>()
const emit = defineEmits<{ dismiss: []; dismissMissedWood: []; backfillMissedWood: [] }>()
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
  <div v-if="missedWood" class="arrival missed-wood">
    <div class="notice" role="alert">
      <Bell :size="20" aria-hidden="true" />
      <div>
        <strong>刚才是不是添柴了？</strong>
        <span class="comparison">（{{ clock(missedWood.lowAt).slice(0, 5) }} 掉到 {{ missedWood.lowTemperature }}℃）</span>
      </div>
    </div>
    <div class="choices">
      <button type="button" :disabled="busy" @click="emit('backfillMissedWood')">是，补记添柴</button>
      <button type="button" :disabled="busy" @click="emit('dismissMissedWood')">不是</button>
    </div>
  </div>
  <div v-if="reminders.length || (stoke && !missedWood)" class="arrival">
    <div class="notice" role="alert">
      <Bell :size="20" aria-hidden="true" />
      <ul>
        <li v-for="reminder in reminders" :key="reminder.temperature">
          到 <strong>{{ reminder.temperature }}℃</strong> 了：{{ reminder.actions.join('，') }}
        </li>
        <li v-if="stoke && !missedWood">
          <strong>温度没升，该添柴了</strong>
          <span class="comparison">{{ stoke.temperature }}℃，{{ comparisonTime(stoke.comparisonMs) }}前 {{ stoke.previousTemperature }}℃</span>
          <span v-if="woodPrediction && !woodPrediction.minutesUntilWood" class="comparison">
            已到预计添柴时刻 {{ clock(woodPrediction.nextWoodAt).slice(0, 5) }}
          </span>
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
.choices { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.next { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; background: var(--celadon); color: var(--glaze); }
.eta { font: 600 14px var(--meter); }
</style>
