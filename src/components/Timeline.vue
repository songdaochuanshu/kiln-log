<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { Fan, ListOrdered, Logs, PanelTop, PencilLine, Thermometer } from 'lucide-vue-next'
import { clock, describe, localDate, type Entry, type Firing } from '../lib/firing'
import EntryEditor from './EntryEditor.vue'

const props = defineProps<{ firing: Firing; busy: boolean; error: string; message?: string }>()
const emit = defineEmits<{ revise: [entryId: string, replacement: Entry | null, onSaved: () => void] }>()
const editing = shallowRef<Entry>()
const icons = { fan: Fan, wood: Logs, damper: PanelTop, temperature: Thermometer }
const count = ref(30)
const recent = computed(() => props.firing.entries.slice(-count.value).reverse())

function save(replacement: Entry | null) {
  if (editing.value) emit('revise', editing.value.id, replacement, () => { editing.value = undefined })
}
</script>

<template>
  <section class="timeline">
    <div class="row">
      <h2><ListOrdered /> 事件时间线</h2>
      <small role="status">{{ message }}</small>
    </div>
    <p v-if="!recent.length" class="empty">记录温度或点按一次操作，时间会自动记下。</p>
    <ol v-else>
      <li v-for="entry in recent" :key="entry.id">
        <button class="event" aria-haspopup="dialog" @click="editing = entry">
          <time :datetime="new Date(entry.at).toISOString()">
            <small v-if="localDate(entry.at) !== firing.date">{{ localDate(entry.at) }}</small>
            {{ clock(entry.at) }}
          </time>
          <component :is="icons[entry.kind]" :size="20" :class="entry.kind" />
          <strong>{{ describe(entry) }}</strong>
          <PencilLine class="edit" :size="17" />
        </button>
      </li>
    </ol>
    <button v-if="recent.length < firing.entries.length" @click="count += 30">加载更早记录</button>
    <EntryEditor v-if="editing" :entry="editing" :firing-date="firing.date" :busy="busy" :error="error"
      @save="save" @close="editing = undefined" />
  </section>
</template>

<style scoped>
.timeline { border-top: 1px solid var(--line); padding-top: 24px; margin-top: 24px; }
.row { margin-bottom: 20px; }
[role=status] { color: var(--ember); }
ol { list-style: none; padding: 0; }
li { border-bottom: 1px solid #302c28; }
.event {
  justify-content: start; min-height: 58px; padding-inline: 0; background: transparent;
  text-align: left; white-space: normal; gap: 12px;
}
.edit { margin-left: auto; color: var(--muted); }
time { font: 15px ui-monospace, monospace; color: var(--muted); min-width: 88px; }
time small { display: block; font-size: 12px; }
button { width: 100%; }
</style>
