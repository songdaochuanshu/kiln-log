<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { PencilLine, Plus } from 'lucide-vue-next'
import { clock, describe, ignitionEntry, localDate, timelineEntries, type Action, type Entry, type Firing } from '../lib/firing'
import FiringGlyph from './FiringGlyph.vue'
import EntryEditor from './EntryEditor.vue'

const props = defineProps<{ firing: Firing; recordedId?: string; recording: boolean; busy: boolean; error: string; message?: string }>()
const emit = defineEmits<{
  revise: [original: Entry, replacement: Entry | null, onSaved: () => void]
  insert: [action: Action, at: number, onSaved: () => void]
}>()
const editing = shallowRef<Entry>()
const backfilling = ref(false)
const PAGE_SIZE = 30
const count = ref(PAGE_SIZE)
const operationsOnly = ref(false)
const preference = 'kiln-log:timeline-filter'
try {
  operationsOnly.value = localStorage.getItem(preference) === 'operations'
} catch { /* Keep the default when storage is blocked. */ }

const filtered = computed(() => timelineEntries(props.firing.entries, operationsOnly.value))
const recent = computed(() => filtered.value.slice(-count.value).reverse())

function setFilter(onlyOperations: boolean) {
  if (operationsOnly.value === onlyOperations) return
  operationsOnly.value = onlyOperations
  count.value = PAGE_SIZE
  try {
    localStorage.setItem(preference, onlyOperations ? 'operations' : 'all')
  } catch { /* Keep the selection for this session. */ }
}

function save(replacement: Entry | null) {
  if (editing.value) emit('revise', editing.value, replacement, () => { editing.value = undefined })
}

function insert(action: Action, at: number) {
  emit('insert', action, at, () => { backfilling.value = false })
}
</script>

<template>
  <section class="timeline">
    <div class="row timeline-heading">
      <h2>烧制记录</h2>
      <small role="status">{{ message }}</small>
      <button class="backfill" aria-haspopup="dialog" :disabled="busy" @click="backfilling = true">
        <Plus :size="17" />补记一笔
      </button>
    </div>
    <div class="filters" role="group" aria-label="筛选烧制记录">
      <button type="button" :aria-pressed="!operationsOnly" @click="setFilter(false)">全部</button>
      <button type="button" :aria-pressed="operationsOnly" @click="setFilter(true)">只看操作</button>
    </div>
    <div v-if="!recent.length" class="empty">
      <template v-if="operationsOnly">这窑还没有操作记录。</template>
      <template v-else-if="recording">点「点火」或记下窑温，时间会自动填好。点一笔记录就能修改。</template>
      <template v-else>这窑还没有记录。<a class="quiet" :href="'#record/' + firing.id">去记第一笔</a></template>
    </div>
    <ol v-else>
      <li v-for="entry in recent" :key="entry.id"
        :class="{ fresh: entry.id === recordedId, 'temperature-row': entry.kind === 'temperature' }">
        <button class="event" aria-haspopup="dialog" @click="editing = entry">
          <time :datetime="new Date(entry.at).toISOString()">
            <small v-if="localDate(entry.at) !== firing.date">{{ localDate(entry.at) }}</small>
            {{ clock(entry.at) }}
          </time>
          <span class="marker" :class="entry.kind">
            <FiringGlyph :kind="entry.kind" :open="(entry.kind === 'damper' && entry.value === '开') || (entry.kind === 'door' && entry.value === '留缝')" />
          </span>
          <strong>{{ describe(entry) }}</strong>
          <PencilLine class="edit" :size="17" />
        </button>
      </li>
    </ol>
    <button v-if="recent.length < filtered.length" @click="count += PAGE_SIZE">加载更早记录</button>
    <EntryEditor v-if="editing" :entry="editing" :firing-date="firing.date" :busy="busy" :error="error"
      @save="save" @close="editing = undefined" />
    <EntryEditor v-if="backfilling" :firing-date="firing.date" :busy="busy" :error="error"
      :has-ignition="!!ignitionEntry(firing.entries)"
      @insert="insert" @close="backfilling = false" />
  </section>
</template>

<style scoped>
.timeline { border-top: 3px double var(--ink); padding-top: 24px; margin-top: 24px; }
.timeline-heading { margin-bottom: 20px; gap: 6px 12px; flex-wrap: wrap; }
.timeline-heading [role=status] { order: 1; flex-basis: 100%; }
.timeline-heading [role=status]:empty { display: none; }
.timeline-heading .backfill { width: auto; padding-inline: 12px; }
.filters { display: flex; gap: 8px; margin-bottom: 12px; }
.filters button { width: auto; min-height: 44px; }
.filters button[aria-pressed="true"] { background: var(--celadon); color: var(--glaze); border-color: var(--glaze); }
[role=status] { color: var(--ember); }
ol { list-style: none; padding: 0; }
.empty a { margin: 4px; color: var(--ember); }
li { position: relative; border-bottom: 1px solid var(--line); }
.fresh::before {
  content: ''; position: absolute; inset: 1px 0; background: var(--clay) var(--grain);
  clip-path: polygon(0 7%, 87% 0, 97% 8%, 94% 16%, 100% 24%, 96% 82%, 98% 90%, 0 99%);
  pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
  .fresh::before { transform-origin: left; animation: brush .58s ease-out both; }
  .fresh .event { animation: enter .22s ease-out; }
  .fresh .marker svg { animation: stamp .32s ease-out; }
  @keyframes brush {
    from { transform: scaleX(.04); }
    50% { transform: scaleX(1); }
    to { opacity: .45; }
  }
  @keyframes enter { from { opacity: .35; transform: translateY(-6px); } }
  @keyframes stamp {
    from { opacity: .2; transform: rotate(-12deg) scale(1.22); }
    60% { transform: rotate(-5deg) scale(.94); }
  }
}
.marker { flex: none; display: grid; place-items: center; position: relative; align-self: stretch; }
.marker svg { width: 21px; height: 21px; background: var(--bg); border: 1px solid currentColor; border-radius: 4px 2px 5px 2px; box-sizing: content-box; padding: 6px; }
.marker::before, .marker::after {
  content: ''; position: absolute; width: 1px; height: calc(50% - 15px); background: var(--line);
}
.marker::before { top: 0; }
.marker::after { bottom: 0; }
li:first-child .marker::before, li:last-child .marker::after { display: none; }
.event {
  position: relative; border: none; justify-content: start; min-height: 62px; padding: 0; background: transparent;
  text-align: left; white-space: normal; gap: 12px;
}
.temperature-row:has(+ .temperature-row) .event,
.temperature-row + .temperature-row .event { min-height: 44px; }
.edit { flex: none; margin-left: auto; color: var(--muted); }
time { font: 15px var(--meter); color: var(--muted); flex: 0 0 88px; }
time small { display: block; font-size: 12px; }
button { width: 100%; }
@media (max-width: 380px) {
  .event { gap: 6px; font-size: 15px; }
}
</style>
