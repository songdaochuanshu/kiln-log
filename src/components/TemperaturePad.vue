<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, Delete, Keyboard } from 'lucide-vue-next'
import RollingDigits from './RollingDigits.vue'
import FiringGlyph from './FiringGlyph.vue'

const props = defineProps<{ last?: number; busy: boolean; predicted?: number }>()
const emit = defineEmits<{ submit: [value: number, reset: () => void, usedPredicted: boolean] }>()
const digits = ref('')
const expanded = ref(false)
const usedPredicted = ref(false)
watch(digits, value => { if (!value) usedPredicted.value = false }, { flush: 'sync' })
const invalid = computed(() => digits.value !== '' &&
  (!/^\d{1,4}$/.test(digits.value) || Number(digits.value) > 2000))

function key(value: string) {
  if (value === '清空') digits.value = ''
  else if (value === '退格') digits.value = digits.value.slice(0, -1)
  else if (digits.value.length < 4) digits.value = (digits.value + value).replace(/^0+(?=\d)/, '')
}

function step(delta: number) {
  const start = digits.value ? Number(digits.value) : props.last ?? 0
  digits.value = String(Math.max(0, Math.min(2000, start + delta)))
}

function fill(value: number, fromPrediction = false) {
  digits.value = String(value)
  usedPredicted.value = fromPrediction
}

function submit() {
  const input = digits.value
  if (props.busy || !input || invalid.value) return
  const fromPrediction = usedPredicted.value
  emit('submit', Number(input), () => {
    if (digits.value === input && usedPredicted.value === fromPrediction) {
      digits.value = ''
      expanded.value = false
    }
  }, fromPrediction)
}
</script>

<template>
  <form @submit.prevent="submit">
    <div class="row">
      <h2><FiringGlyph kind="temperature" /> 窑温</h2>
      <small v-if="last === undefined && predicted === undefined">点读数输入，或选常用温度</small>
      <span class="row-actions">
        <button v-if="predicted !== undefined" type="button" class="reuse predicted"
          :aria-label="'使用预测温度 ' + predicted + ' 摄氏度'" @click="fill(predicted, true)">
          预测 <RollingDigits :digits="String(predicted)" /> °C · 点用
        </button>
        <button v-if="last !== undefined" type="button" class="reuse" :aria-label="'沿用上次 ' + last + ' 摄氏度'" @click="fill(last)">
          沿用上次 <RollingDigits :digits="String(last)" /> °C
        </button>
      </span>
    </div>
    <div class="display">
      <div class="reading" :class="{ rolling: digits && !invalid }">
        <input aria-label="当前窑温（摄氏度）" type="text" inputmode="none" v-model="digits"
          placeholder="—" :aria-invalid="invalid" autocomplete="off" @focus="expanded = true" @click="expanded = true">
        <RollingDigits v-if="!invalid" :digits="digits" />
      </div>
      <span class="unit">°C</span>
      <button type="button" class="icon-button" aria-label="切换数字键盘"
        :aria-expanded="expanded" @click="expanded = !expanded"><Keyboard :size="28" /></button>
    </div>
    <p v-if="invalid" role="alert">请输入 0 到 2000 之间的整数。</p>
    <div v-if="expanded" class="keypad">
      <button v-for="digit in ['1','2','3','4','5','6','7','8','9','清空','0','退格']"
        :key="digit" type="button" :aria-label="digit" @click="key(digit)">
        <Delete v-if="digit === '退格'" /><small v-else-if="digit === '清空'">清空</small>
        <template v-else>{{ digit }}</template>
      </button>
    </div>
    <div class="four presets">
      <button v-for="value in [600, 900, 1100, 1250]" :key="value" type="button"
        @click="fill(value)">{{ value }}°</button>
    </div>
    <div class="four steps">
      <button v-for="delta in [-50, -10, 10, 50]" :key="delta" type="button"
        :disabled="invalid" @click="step(delta)">{{ delta > 0 ? '+' : '−' }}{{ Math.abs(delta) }}</button>
    </div>
    <div class="fine steps" role="group" aria-label="细调温度">
      <button v-for="delta in [-5, -2, -1, 1, 2, 5]" :key="delta" type="button"
        :disabled="invalid" @click="step(delta)">{{ delta > 0 ? '+' : '−' }}{{ Math.abs(delta) }}</button>
    </div>
    <button type="submit" class="primary" :disabled="busy || !digits || invalid"><Check /> 记录温度</button>
  </form>
</template>

<style scoped>
form { display: grid; gap: 10px; }
.row { min-height: 44px; gap: 6px; }
.reuse .wheels { font: bold 16px/1.1 var(--meter); }
.reuse { gap: 4px; font-size: 14px; min-height: 44px; padding: 6px 10px; background: var(--clay); color: #793018; border: none; }
.display {
  display: flex; align-items: center; gap: 6px; background: var(--coal) var(--grain);
  color: #ffac69; padding: 0 8px; border-radius: 3px; border-bottom: 3px solid var(--ember);
}
.display:focus-within { outline: 2px solid var(--ember); outline-offset: 2px; }
.reading { position: relative; min-width: 0; flex: 1; font: bold clamp(42px, 13vw, 58px)/1 var(--meter); }
.reading input {
  color: inherit; text-align: right; background: none; border: none; padding: 0; outline: none; height: 80px;
}
.reading input::placeholder { color: #c4b49b; }
/* Leave the native reading visible while editing, including selection and IME input. */
.reading .wheels {
  visibility: hidden; position: absolute; inset: 0; align-items: center; justify-content: flex-end;
}
@media (prefers-reduced-motion: no-preference) {
  .rolling input:not(:focus) { color: transparent; }
  .rolling input:not(:focus) + .wheels { visibility: visible; }
}
@media (forced-colors: active) {
  .rolling input:not(:focus) { color: CanvasText; }
  .rolling input:not(:focus) + .wheels { display: none; }
}
.unit { font-size: 22px; }
.display button { color: #e3ddcd; }
.keypad, .four { display: grid; gap: 8px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.keypad { grid-template-columns: repeat(3, 1fr); }
.keypad button { font-size: 25px; min-height: 56px; }
.steps button { font: 600 21px var(--meter); }
.fine { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
.fine button { min-width: 0; font-size: 18px; }
.four button, .fine button { padding-inline: 0; }
.presets button { color: #77351e; background: var(--clay); border-color: #ceab8d; font-size: 17px; }
.primary { min-height: 60px; font-size: 20px; }
p { color: var(--ember); margin: 0; }
</style>

<style scoped>
.row-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.reuse.predicted{background:#e7f0ec;color:#20584c}
</style>
