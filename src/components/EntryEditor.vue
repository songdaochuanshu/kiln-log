<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import { clock, describe, legacyFan, localDate, sameEntry, type Entry } from '../lib/firing'

const props = defineProps<{ entry: Entry; firingDate: string; busy: boolean; error: string }>()
const emit = defineEmits<{ save: [replacement: Entry | null]; close: [] }>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())

const original = props.entry
const date = ref(localDate(original.at))
const time = ref(clock(original.at).split(':'))
const operation = ref<'添柴' | '开' | '关'>(original.kind === 'damper' ? original.value : '添柴')
const keepLegacy = ref(legacyFan(original))
const digits = ref(!keepLegacy.value && (original.kind === 'temperature' || original.kind === 'fan')
  ? String(original.value) : '')
const max = original.kind === 'temperature' ? 2000 : 220
const validValue = computed(() => /^\d+$/.test(digits.value) && Number(digits.value) <= max)

const timestamp = computed(() => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return null
  if (!time.value.every((part, i) => /^\d{1,2}$/.test(part) && Number(part) <= (i === 0 ? 23 : 59))) return null
  const localTime = time.value.map(part => part.padStart(2, '0')).join(':')
  // Preserve milliseconds (and order) when only the reading changed.
  if (date.value === localDate(original.at) && localTime === clock(original.at)) return original.at
  const at = new Date(date.value + 'T' + localTime).getTime()
  if (!Number.isFinite(at) || localDate(at) !== date.value || clock(at) !== localTime) return null
  return at
})

const replacement = computed<Entry | null>(() => {
  const at = timestamp.value
  if (at === null) return null
  const id = original.id
  if (keepLegacy.value) return { ...original, at }
  if (original.kind === 'temperature' || original.kind === 'fan') {
    if (!validValue.value) return null
    const value = Number(digits.value)
    if (original.kind === 'temperature') return { id, at, kind: 'temperature', value }
    return { id, at, kind: 'fan', mode: 'voltage', value }
  }
  if (operation.value === '添柴') return { id, at, kind: 'wood' }
  return { id, at, kind: 'damper', value: operation.value }
})

const changed = computed(() => replacement.value !== null && !sameEntry(original, replacement.value))

function submit() {
  // Only an explicit, confirmed deletion may send null.
  if (!props.busy && changed.value && replacement.value) emit('save', replacement.value)
}

function remove() {
  if (props.busy) return
  if (window.confirm('删除 ' + localDate(original.at) + ' ' + clock(original.at) + ' 的「' + describe(original) + '」？此操作无法撤销。')) {
    emit('save', null)
  }
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="edit-title" @cancel.prevent="!busy && emit('close')">
    <h2 id="edit-title">编辑记录</h2>
    <form @submit.prevent="submit">
      <div v-if="keepLegacy" class="row">
        <strong>{{ describe(original) }}</strong>
        <button type="button" @click="keepLegacy = false">改为电压</button>
      </div>
      <label v-else-if="original.kind === 'temperature' || original.kind === 'fan'">
        {{ original.kind === 'temperature' ? '窑温（°C）' : '风机电压（V）' }} · 0–{{ max }}
        <input v-model="digits" inputmode="numeric" required autocomplete="off" @focus="($event.target as HTMLInputElement).select()">
        <small v-if="!validValue" role="alert">请输入 0 到 {{ max }} 之间的整数。</small>
      </label>
      <div v-else class="choices">
        <button v-for="choice in (['添柴', '开', '关'] as const)" :key="choice" type="button"
          :aria-pressed="operation === choice" @click="operation = choice">
          {{ choice === '添柴' ? choice : '闸板' + choice }}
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
      <small v-else-if="timestamp > Date.now()" class="warning">时间晚于现在，这条记录会排在当前读数之后。</small>
      <small v-if="error" role="alert">{{ error }}</small>
      <div class="actions">
        <button type="button" :disabled="busy" @click="emit('close')">取消</button>
        <button class="primary" type="submit" :disabled="busy || !changed">保存修改</button>
      </div>
      <button type="button" class="delete" :disabled="busy" @click="remove"><Trash2 :size="18" />删除这条记录</button>
    </form>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(94%, 420px); max-height: 90dvh; overflow: auto; overscroll-behavior: contain; border-radius: 12px;
  background: #28241f; border: 1px solid var(--line); color: inherit;
}
dialog::backdrop { background: #000b; }
form, label, .choices, .actions { display: grid; gap: 10px; min-width: 0; }
form { gap: 16px; }
label { font-size: 15px; color: var(--muted); }
.choices { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.actions { grid-template-columns: 1fr 2fr; }
input, button { font-size: 18px; min-height: 54px; padding-inline: 8px; }
.choices button { padding-inline: 2px; font-size: clamp(16px, 5vw, 18px); }
.choices input { text-align: center; }
button[aria-pressed=true] { box-shadow: inset 0 0 0 2px var(--ember); color: var(--ember); }
.delete { background: transparent; font-size: 16px; }
.warning { color: #ffd27f; }
.delete, [role=alert] { color: #ff9c80; }
</style>
