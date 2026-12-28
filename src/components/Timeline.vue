<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { Fan, ListOrdered, Logs, PanelTop, PencilLine, Thermometer } from 'lucide-vue-next'
import { clock, describe, localDate, type Entry, type Firing } from '../lib/firing'
import EntryEditor from './EntryEditor.vue'

const props = defineProps<{ firing: Firing; recording: boolean; busy: boolean; error: string; message?: string }>()
const emit = defineEmits<{ revise: [original: Entry, replacement: Entry | null, onSaved: () => void] }>()
const editing = shallowRef<Entry>()
const icons = { fan: Fan, wood: Logs, damper: PanelTop, temperature: Thermometer }
const count = ref(30)
const recent = computed(() => props.firing.entries.slice(-count.value).reverse())

function save(replacement: Entry | null) {
  if (editing.value) emit('revise', editing.value, replacement, () => { editing.value = undefined })
}
</script>

<template>
  <section class="timeline">
    <div class="row">
      <h2><ListOrdered /> 事件时间线</h2>
      <small role="status">{{ message }}</small>
    </div>
    <div v-if="!recent.length" class="empty">
      <template v-if="recording">记下窑温或点「添柴」，时间会自动填好。点一笔记录就能修改。</template>
      <template v-else>这窑还没有记录。<a class="quiet" :href="'#record/' + firing.id">去记第一笔</a></template>
    </div>
    <ol v-else>
      <li v-for="entry in recent" :key="entry.id">
        <button class="event" aria-haspopup="dialog" @click="editing = entry">
          <time :datetime="new Date(entry.at).toISOString()">
            <small v-if="localDate(entry.at) !== firing.date">{{ localDate(entry.at) }}</small>
            {{ clock(entry.at) }}
          </time>
          <span class="marker" :class="entry.kind"><component :is="icons[entry.kind]" :size="19" /></span>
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
.empty a { margin: 4px; color: var(--ember); }
li { border-bottom: 1px solid #302c28; }
.marker { flex: none; display: grid; place-items: center; position: relative; align-self: stretch; }
.marker svg { background: #292621; border-radius: 50%; box-sizing: content-box; padding: 6px; }
.marker::before, .marker::after {
  content: ''; position: absolute; width: 1px; height: calc(50% - 15px); background: var(--line);
}
.marker::before { top: 0; }
.marker::after { bottom: 0; }
li:first-child .marker::before, li:last-child .marker::after { display: none; }
.event {
  justify-content: start; min-height: 58px; padding: 0; background: transparent;
  text-align: left; white-space: normal; gap: 12px;
}
.edit { flex: none; margin-left: auto; color: var(--muted); }
time { font: 15px ui-monospace, monospace; color: var(--muted); flex: 0 0 88px; }
time small { display: block; font-size: 12px; }
button { width: 100%; }
@media (max-width: 380px) {
  .event { gap: 6px; font-size: 15px; }
}
</style>
