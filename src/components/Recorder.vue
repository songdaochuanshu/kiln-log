<script setup lang="ts">
import { computed, ref } from 'vue'
import FiringGlyph from './FiringGlyph.vue'
import TemperaturePad from './TemperaturePad.vue'
import FanPanel from './FanPanel.vue'
import ForecastPanel from './ForecastPanel.vue'
import ForecastVerification from './ForecastVerification.vue'
import FiringReminders from './FiringReminders.vue'
import LastWood from './LastWood.vue'
import { clock, doorLabel, finishEntry, ignitionEntry, latest, lastWoodTime, legacyFan, localDate, type Action, type Firing } from '../lib/firing'
import type { Forecast } from '../lib/forecast'
import { woodCycles } from '../lib/woodCycles'
import type { MissedWoodReminder, NodeReminder, StokeReminder } from '../lib/reminders'
import type { AiForecast, AiState } from '../useForecast'

const props = defineProps<{
  firing: Firing; reminders: NodeReminder[]; stoke?: StokeReminder; busy: boolean; message?: string; fanMessage?: string
  missedWood?: MissedWoodReminder
  now: number
  localForecast?: Forecast; ai?: AiForecast; aiState: AiState; aiUpdatedAt?: number; aiError?: string
}>()
const emit = defineEmits<{
  record: [action: Action, reset?: () => void, usedPrediction?: boolean]; dismissReminders: []; dismissMissedWood: []; backfillMissedWood: []
}>()
const fan = computed(() => latest(props.firing, 'fan', props.now))
const currentVoltage = computed(() => fan.value && !legacyFan(fan.value) ? fan.value.value : undefined)
const damper = computed(() => latest(props.firing, 'damper')?.value)
const door = computed(() => latest(props.firing, 'door')?.value)
const ignition = computed(() => ignitionEntry(props.firing.entries))
const cone = computed(() => latest(props.firing, 'cone', props.now)?.value)
const finish = computed(() => finishEntry(props.firing.entries, props.now))
const hasFinish = computed(() => !!finishEntry(props.firing.entries))
const lastWood = computed(() => lastWoodTime(props.firing.entries, props.now))
const cycles = computed(() => woodCycles(props.firing.entries, props.now))
const voltage = ref('')
const validVoltage = computed(() => /^\d{1,3}$/.test(voltage.value) && Number(voltage.value) <= 220)
const confirming = ref(false)
const observedVoltage = ref('')
const validObservedVoltage = computed(() => /^\d{1,3}$/.test(observedVoltage.value) && Number(observedVoltage.value) <= 220)

function confirmVoltage() {
  if (props.busy || !validObservedVoltage.value) return
  emit('record', { kind: 'fan', mode: 'voltage', value: Number(observedVoltage.value), confirmed: true }, () => {
    confirming.value = false
    observedVoltage.value = ''
  })
}

const simulated = ref(false)
const preference = 'kiln-log:fan-panel'
try {
  simulated.value = localStorage.getItem(preference) === 'simulated'
} catch { /* Storage may be blocked. Keep the in-memory setting. */ }

function setPanel(enabled: boolean) {
  simulated.value = enabled
  try {
    localStorage.setItem(preference, enabled ? 'simulated' : 'simple')
  } catch { /* The panel still works for this session. */ }
}

function recordVoltage(value: number) {
  if (props.busy) return
  const input = voltage.value
  emit('record', { kind: 'fan', mode: 'voltage', value }, () => {
    if (voltage.value === input) voltage.value = ''
  })
}
</script>

<template>
  <section class="recorder" aria-label="窑边记录">
    <div class="fan-status">
      <div class="fan-status-row">
        <span v-if="fan">
          <strong>{{ fan.confirmed ? '上次确认' : '上次记录' }} {{ currentVoltage === undefined ? '旧档位 ' + fan.value : currentVoltage + 'V' }}</strong>
          <small> · {{ localDate(fan.at) === localDate(now) ? '' : localDate(fan.at) + ' ' }}{{ clock(fan.at) }}</small>
        </span>
        <strong v-else>还没有风机电压记录</strong>
        <button type="button" :aria-expanded="confirming" :disabled="busy" @click="confirming = !confirming">确认当前电压</button>
      </div>
      <form v-if="confirming" class="custom" @submit.prevent="confirmVoltage">
        <input v-model="observedVoltage" type="text" inputmode="numeric" autocomplete="off" required
          aria-label="实看风机电压（V）" placeholder="实看电压 0–220V" pattern="[0-9]{1,3}">
        <button type="submit" class="primary" :disabled="busy || !validObservedVoltage">保存确认</button>
      </form>
      <small v-if="fanMessage && fan?.confirmed" role="status">{{ fanMessage }}</small>
    </div>
    <LastWood :last-wood="lastWood" :cycles="cycles" :stall-minutes="localForecast?.stallMinutes" :peak-temperature="localForecast?.peakTemperature"
      :next-wood-at="localForecast?.stallMinutes === undefined ? undefined : localForecast.anchorAt + localForecast.stallMinutes * 60000" />
    <TemperaturePad :busy="busy" :last="latest(firing, 'temperature')?.value"
      :predicted="localForecast?.status === 'ready' && !localForecast.stale ? localForecast.current : undefined"
      @submit="(value, reset, used) => emit('record', { kind: 'temperature', value }, reset, used)" />
    <FiringReminders v-if="!finish" :firing="firing" :forecast="localForecast" :reminders="reminders" :stoke="stoke"
      :missed-wood="missedWood" :busy="busy" @dismiss="emit('dismissReminders')"
      @dismiss-missed-wood="emit('dismissMissedWood')" @backfill-missed-wood="emit('backfillMissedWood')" />
    <div class="quick">
      <button :disabled="busy || !!finish" class="wood" @click="$emit('record', { kind: 'wood' })"><FiringGlyph kind="wood" /> 添柴</button>
      <button v-for="value in (['开', '关'] as const)" :key="value" :disabled="busy" :aria-pressed="damper === value"
        @click="$emit('record', { kind: 'damper', value })">
        <FiringGlyph kind="damper" :open="value === '开'" />闸板{{ value }}
      </button>
      <button class="ignition" :disabled="busy || !!ignition" :aria-pressed="!!ignition"
        @click="$emit('record', { kind: 'ignition' })">
        <FiringGlyph kind="ignition" />
        <span v-if="ignition">已点火 <small>{{ clock(ignition.at).slice(0, 5) }}</small></span>
        <span v-else>点火</span>
      </button>
      <button v-for="value in (['未倒', '倒了'] as const)" :key="value" :disabled="busy" :aria-pressed="cone === value"
        @click="$emit('record', { kind: 'cone', value })">
        <FiringGlyph kind="cone" />火照{{ value }}
      </button>
      <button class="ignition" :disabled="busy || hasFinish" :aria-pressed="!!finish"
        @click="$emit('record', { kind: 'finish' })">
        <FiringGlyph kind="finish" />
        <span v-if="finish">已驻火 <small>{{ clock(finish.at).slice(0, 5) }}</small></span>
        <span v-else>{{ hasFinish ? '已记驻火时间' : '驻火' }}</span>
      </button>
      <button v-for="value in (['留缝', '关闭'] as const)" :key="value" :disabled="busy" :aria-pressed="door === value"
        @click="$emit('record', { kind: 'door', value })">
        <FiringGlyph kind="door" :open="value === '留缝'" />{{ doorLabel(value) }}
      </button>
    </div>
    <small class="feedback" role="status"><span v-if="message" :key="message">{{ message }}</span></small>
    <ForecastPanel v-if="!finish" :local="localForecast" :ai="ai" :ai-state="aiState" :ai-updated-at="aiUpdatedAt" :ai-error="aiError"
      />
    <ForecastVerification :firing="firing" :now="now" :correction="localForecast?.appliedCorrection" />
    <div class="row">
      <h2><FiringGlyph kind="fan" /> 风机电压</h2>
    </div>
    <div class="modes" role="group" aria-label="风机面板">
      <button :aria-pressed="!simulated" @click="setPanel(false)">精简版</button>
      <button :aria-pressed="simulated" @click="setPanel(true)">模拟版</button>
    </div>
    <FanPanel v-if="simulated" :entry="fan" :busy="busy" :message="fan?.confirmed ? undefined : fanMessage"
      @record="recordVoltage" />
    <template v-else>
      <div class="fan">
        <button v-for="value in [0, 100, 120, 130, 150, 180, 200, 220]" :key="value"
          :disabled="busy" :aria-pressed="currentVoltage === value" @click="recordVoltage(value)">{{ value || '0 关' }}</button>
      </div>
      <form class="custom" @submit.prevent="validVoltage && recordVoltage(Number(voltage))">
        <input v-model="voltage" type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off"
          aria-label="自定义风机电压（V）" placeholder="自定义 0–220V" required pattern="[0-9]{1,3}">
        <button type="submit" class="primary" :disabled="busy || !validVoltage">记录电压</button>
      </form>
      <p v-if="voltage && !validVoltage" role="alert">请输入 0 到 220 之间的整数。</p>
      <small class="feedback" role="status"><span v-if="fanMessage && !fan?.confirmed" :key="fanMessage">{{ fanMessage }}</span></small>
    </template>
  </section>
</template>

<style scoped>
.fan-status { position: sticky; top: 0; z-index: 2; margin-bottom: 10px; padding: 8px 10px;
  background: var(--celadon); color: var(--glaze); border: 1px solid var(--glaze); border-radius: 4px; }
.fan-status-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; }
.fan-status-row button { min-height: 44px; }
.quick, .fan { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.quick { padding-top: 18px; }
.feedback { display: block; min-height: 30px; line-height: 30px; text-align: center; color: var(--ember); }
@media (prefers-reduced-motion: no-preference) {
  .feedback span { display: inline-block; animation: saved .18s ease-out; }
  @keyframes saved { from { opacity: 0; transform: translateY(4px); } }
}
.quick button { min-height: 84px; flex-direction: column; padding-inline: 0; font-size: 18px; }
.quick .ignition { gap: 4px; padding-block: 4px; }
.ignition small { display: block; color: inherit; font: 13px var(--meter); }
.ignition[aria-pressed=true]:disabled { opacity: 1; }
.wood { background: var(--clay) var(--grain); color: #823910; border-color: #bb8866; }
.row { padding-top: 20px; border-top: 3px double var(--ink); }
.row svg { color: var(--glaze); }
.modes { display: grid; grid-template-columns: 1fr 1fr; margin: 12px 0; border-bottom: 1px solid var(--glaze); }
.modes button { border: none; border-radius: 0; background: transparent; color: var(--muted); }
.fan { grid-template-columns: repeat(4, 1fr); }
.fan button { font-size: 21px; padding-inline: 0; min-height: 56px; }
button[aria-pressed=true] { color: #fffaf0; border-color: var(--glaze); background: var(--glaze) var(--grain); }
.modes button[aria-pressed=true] { background: var(--celadon); color: var(--glaze); box-shadow: inset 0 -3px var(--glaze); }
.custom button { background-color: var(--glaze); border-color: #1c4944; box-shadow: inset 0 -2px #18352c57; }
.custom { display: flex; gap: 8px; margin-top: 10px; }
.custom input, .custom button { min-height: 58px; font-size: 18px; }
.custom input { flex: 1; padding-inline: 10px; }
@media (max-width: 380px) {
  .custom input, .custom button { font-size: 16px; padding-inline: 8px; }
  .fan button { font-size: 18px; }
}
p { color: var(--ember); }
</style>
