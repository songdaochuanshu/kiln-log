<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import { clock, describe, doorLabel, legacyFan, localDate, sameEntry, type Action, type Entry } from '../lib/firing'

const props = defineProps<{ entry?: Entry; hasIgnition?: boolean; hasFinish?: boolean; firingDate: string; busy: boolean; error: string }>()
const emit = defineEmits<{ save: [replacement: Entry | null]; insert: [action: Action, at: number]; close: [] }>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())

const original = props.entry
const initialAt = original?.at ?? Date.now() - 15 * 60000
const date = ref(localDate(initialAt))
const time = ref(clock(initialAt).split(':'))
const operations = ['添柴', '开', '关'] as const
const doors = ['留缝', '关闭'] as const
const cones = ['未倒', '倒了'] as const
const entryTypes = [...operations, ...doors, ...cones, '点火', '驻火', '温度', '风机电压'] as const
const operation = ref<typeof entryTypes[number]>(original?.kind === 'ignition' ? '点火' : original?.kind === 'finish' ? '驻火' : '添柴')
if (original?.kind === 'damper' || original?.kind === 'door' || original?.kind === 'cone') operation.value = original.value
const keepLegacy = ref(original ? legacyFan(original) : false)
const digits = ref(!keepLegacy.value && (original?.kind === 'temperature' || original?.kind === 'fan')
  ? String(original.value) : '')
const numericKind = computed(() => {
  if (original) return original.kind === 'temperature' || original.kind === 'fan' ? original.kind : undefined
  if (operation.value === '温度') return 'temperature'
  if (operation.value === '风机电压') return 'fan'
})
const max = computed(() => numericKind.value === 'temperature' ? 2000 : 220)
const validValue = computed(() => /^\d+$/.test(digits.value) && Number(digits.value) <= max.value)
const quickTimes = [5, 15, 30, 60]

function choiceLabel(choice: typeof entryTypes[number]) {
  if (choice === '开' || choice === '关') return '闸板' + choice
  if (choice === '留缝' || choice === '关闭') return doorLabel(choice)
  if (choice === '未倒' || choice === '倒了') return '火照' + choice
  return choice
}

function choose(choice: typeof entryTypes[number]) {
  if (choice !== operation.value) digits.value = ''
  operation.value = choice
}

function minutesAgo(minutes: number) {
  const at = Date.now() - minutes * 60000
  date.value = localDate(at)
  time.value = clock(at).split(':')
}

const timestamp = computed(() => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return null
  if (!time.value.every((part, i) => /^\d{1,2}$/.test(part) && Number(part) <= (i === 0 ? 23 : 59))) return null
  const localTime = time.value.map(part => part.padStart(2, '0')).join(':')
  // Preserve milliseconds (and order) when only the reading changed.
  if (original && date.value === localDate(original.at) && localTime === clock(original.at)) return original.at
  const at = new Date(date.value + 'T' + localTime).getTime()
  if (!Number.isFinite(at) || localDate(at) !== date.value || clock(at) !== localTime) return null
  return at
})

const action = computed<Action | undefined>(() => {
  if (numericKind.value) {
    if (!validValue.value) return
    const value = Number(digits.value)
    return numericKind.value === 'temperature' ? { kind: 'temperature', value } : { kind: 'fan', mode: 'voltage', value, ...(original?.kind === 'fan' && original.confirmed ? { confirmed: true } : {}) }
  }
  if (operation.value === '留缝' || operation.value === '关闭') return { kind: 'door', value: operation.value }
  if (operation.value === '未倒' || operation.value === '倒了') return { kind: 'cone', value: operation.value }
  if (operation.value === '驻火' && (!props.hasFinish || original?.kind === 'finish')) return { kind: 'finish' }
  if (operation.value === '点火' && !props.hasIgnition) return { kind: 'ignition' }
  if (operation.value === '添柴') return { kind: 'wood' }
  if (operation.value === '开' || operation.value === '关') return { kind: 'damper', value: operation.value }
})

const replacement = computed<Entry | undefined>(() => {
  const at = timestamp.value
  if (!original || at === null) return
  if (keepLegacy.value) return { ...original, at }
  if (action.value) return { ...action.value, id: original.id, at }
})

const changed = computed(() => original && replacement.value && !sameEntry(original, replacement.value))
const canInsert = computed(() => action.value && timestamp.value !== null && timestamp.value <= Date.now())

function submit() {
  if (props.busy) return
  if (original) {
    if (changed.value && replacement.value) emit('save', replacement.value)
  } else if (action.value && timestamp.value !== null && timestamp.value <= Date.now()) {
    emit('insert', action.value, timestamp.value)
  }
}

function remove() {
  if (!original || props.busy) return
  if (window.confirm('删除 ' + localDate(original.at) + ' ' + clock(original.at) + ' 的「' + describe(original) + '」？此操作无法撤销。')) {
    emit('save', null)
  }
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="edit-title" @cancel.prevent="!busy && emit('close')">
    <h2 id="edit-title">{{ original ? '编辑记录' : '补记一笔' }}</h2>
    <form @submit.prevent="submit">
      <div v-if="!original" class="choices">
        <button v-for="choice in entryTypes" :key="choice" type="button"
          :aria-pressed="operation === choice" :disabled="(choice === '点火' && hasIgnition) || (choice === '驻火' && hasFinish)" @click="choose(choice)">
          {{ choiceLabel(choice) }}
        </button>
      </div>
      <div v-if="original && keepLegacy" class="row">
        <strong>{{ describe(original) }}</strong>
        <button type="button" @click="keepLegacy = false">改为电压</button>
      </div>
      <label v-else-if="numericKind">
        {{ numericKind === 'temperature' ? '窑温（°C）' : '风机电压（V）' }} · 0–{{ max }}
        <input v-model="digits" inputmode="numeric" required autocomplete="off" @focus="($event.target as HTMLInputElement).select()">
        <small v-if="!validValue" role="alert">请输入 0 到 {{ max }} 之间的整数。</small>
      </label>
      <strong v-else-if="original?.kind === 'ignition' || original?.kind === 'finish'">{{ describe(original) }}</strong>
      <div v-else-if="original" class="choices" :class="{ 'door-choices': original.kind === 'door' }">
        <button v-for="choice in (original.kind === 'door' ? doors : original.kind === 'cone' ? cones : operations)" :key="choice" type="button"
          :aria-pressed="operation === choice" @click="operation = choice">
          {{ choiceLabel(choice) }}
        </button>
      </div>
      <div v-if="!original" class="choices quick-times">
        <button v-for="minutes in quickTimes" :key="minutes" type="button" @click="minutesAgo(minutes)">
          {{ minutes }} 分钟前
        </button>
      </div>
      <label>记录日期
        <input v-model="date" type="date" required max="9999-12-31">
        <small v-if="date && date !== firingDate">跨日记录仍归入 {{ firingDate }} 这次烧制。</small>
      </label>
      <div class="choices">
        <label v-for="(unit, i) in ['时', '分', '秒']" :key="unit">{{ unit }}
          <input v-model="time[i]" inputmode="numeric" maxlength="2" required
            autocomplete="off" @focus="($event.target as HTMLInputElement).select()">
        </label>
      </div>
      <small v-if="timestamp === null" role="alert">请填写有效日期和时间（00:00:00–23:59:59）。</small>
      <small v-else-if="timestamp > Date.now()" class="warning">{{ original ? '时间晚于现在，这条记录会排在当前读数之后。' : '请选择当前或过去的时间。' }}</small>
      <small v-if="error" role="alert">{{ error }}</small>
      <div class="actions">
        <button type="button" :disabled="busy" @click="emit('close')">取消</button>
        <button class="primary" type="submit" :disabled="busy || (original ? !changed : !canInsert)">{{ original ? '保存修改' : '保存补记' }}</button>
      </div>
      <button v-if="original" type="button" class="delete" :disabled="busy" @click="remove"><Trash2 :size="18" />删除这条记录</button>
    </form>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(94%, 420px); max-height: 90dvh; overflow: auto; overscroll-behavior: contain;
}
form, label, .choices, .actions { display: grid; gap: 10px; min-width: 0; }
form { gap: 16px; }
label { font-size: 15px; color: var(--muted); }
.choices { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.actions { grid-template-columns: 1fr 2fr; }
input, button { font-size: 18px; min-height: 54px; padding-inline: 8px; }
.choices button { padding-inline: 2px; font-size: clamp(16px, 5vw, 18px); }
.door-choices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.quick-times { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.quick-times button { font-size: 14px; white-space: normal; }
.choices input { text-align: center; }
button[aria-pressed=true] { box-shadow: inset 0 0 0 2px var(--ember); color: var(--ember); }
.delete { background: transparent; font-size: 16px; }
.warning { color: var(--ember); }
.delete, [role=alert] { color: var(--ember); }
</style>
