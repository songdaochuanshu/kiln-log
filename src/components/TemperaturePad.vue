<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Delete, Keyboard, Thermometer } from 'lucide-vue-next'

const props = defineProps<{ last?: number }>()
const emit = defineEmits<{ submit: [value: number, reset: () => void] }>()
const digits = ref('')
const expanded = ref(false)
const invalid = computed(() => Number(digits.value) > 2000)

function typeDigits(event: Event) {
  const input = event.target as HTMLInputElement
  input.value = input.value.replace(/\D/g, '')
  digits.value = input.value
}

function key(value: string) {
  if (value === '清空') digits.value = ''
  else if (value === '退格') digits.value = digits.value.slice(0, -1)
  else if (digits.value.length < 4) digits.value = (digits.value + value).replace(/^0+(?=\d)/, '')
}

function step(delta: number) {
  const start = digits.value ? Number(digits.value) : props.last ?? 0
  digits.value = String(Math.max(0, Math.min(2000, start + delta)))
}

function submit() {
  const input = digits.value
  if (!input || invalid.value) return
  emit('submit', Number(input), () => {
    if (digits.value === input) {
      digits.value = ''
      expanded.value = false
    }
  })
}
</script>

<template>
  <form @submit.prevent="submit">
    <div class="row">
      <h2><Thermometer /> 窑温</h2>
      <small>{{ last === undefined ? '尚未测温' : '上次 ' + last + ' °C' }}</small>
    </div>
    <div class="display">
      <input aria-label="当前窑温（摄氏度）" type="text" inputmode="none" maxlength="4"
        placeholder="—" :value="digits" autocomplete="off" @focus="expanded = true" @click="expanded = true"
        @input="typeDigits">
      <span>°C</span>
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
        @click="digits = String(value)">{{ value }}°</button>
    </div>
    <div class="four steps">
      <button v-for="delta in [-50, -10, 10, 50]" :key="delta" type="button"
        @click="step(delta)">{{ delta > 0 ? '+' : '−' }}{{ Math.abs(delta) }}</button>
    </div>
    <button type="submit" class="primary" :disabled="!digits || invalid"><Check /> 记录温度</button>
  </form>
</template>

<style scoped>
form { display: grid; gap: 10px; }
.display { display: flex; align-items: center; gap: 8px; background: #0e0e0c; padding: 0 8px; border-radius: 9px; }
.display:focus-within { outline: 2px solid var(--ember); }
.display input {
  font: bold 54px/1 ui-monospace, monospace; color: var(--ember); text-align: right;
  background: none; border: none; padding: 6px 0; outline: none; height: 80px;
}
.display span { font-size: 24px; color: var(--ember); margin-right: 8px; }
.display button { color: var(--muted); }
.keypad, .four { display: grid; gap: 8px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.keypad { grid-template-columns: repeat(3, 1fr); }
.keypad button { font-size: 25px; min-height: 56px; }
.steps button { font: 600 21px ui-monospace, monospace; }
.four button { padding-inline: 0; }
.presets button { color: #ffb485; background: #32251d; font-size: 17px; }
.primary { min-height: 60px; font-size: 20px; }
p { color: #ff9c80; margin: 0; }
</style>
