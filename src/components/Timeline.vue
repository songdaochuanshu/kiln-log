<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { ChevronRight, PencilLine, Plus } from 'lucide-vue-next'
import { clock, describe, expandedTimelineRows, finishEntry, ignitionEntry, localDate, timelineEntries, timelineRows, type Action, type Entry, type Firing } from '../lib/firing'
import { curveClock } from '../lib/curve'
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
const fold = ref(true)
const expanded = ref(new Set<string>())
const preference = 'kiln-log:timeline-filter'
const foldPreference = 'kiln-log:fold-temperatures'
try {
  operationsOnly.value = localStorage.getItem(preference) === 'operations'
  fold.value = localStorage.getItem(foldPreference) !== 'off'
} catch { /* Keep the default when storage is blocked. */ }

const filtered = computed(() => timelineEntries(props.firing.entries, operationsOnly.value))
const rows = computed(() => timelineRows(filtered.value, fold.value))
const recent = computed(() => expandedTimelineRows(rows.value.slice(0, count.value), expanded.value))

function toggleFold() {
  fold.value = !fold.value
  expanded.value.clear()
  count.value = PAGE_SIZE
  try {
    localStorage.setItem(foldPreference, fold.value ? 'on' : 'off')
  } catch { /* Keep the selection for this session. */ }
}

function toggleGroup(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id)
  else expanded.value.add(id)
}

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
      <button v-if="!operationsOnly" type="button" :aria-pressed="fold" @click="toggleFold">折叠温度</button>
    </div>
    <div v-if="!recent.length" class="empty">
      <template v-if="operationsOnly">这窑还没有操作记录。</template>
      <template v-else-if="recording">点「点火」或记下窑温，时间会自动填好。点一笔记录就能修改。</template>
      <template v-else>这窑还没有记录。<a class="quiet" :href="'#record/' + firing.id">去记第一笔</a></template>
    </div>
    <ol v-else>
      <template v-for="row in recent" :key="row.id">
        <li v-if="'readings' in row">
          <button class="event temperature-group" type="button" :aria-expanded="expanded.has(row.id)" @click="toggleGroup(row.id)">
            <span>{{ clock(row.readings[0].at).slice(0, 5) }}–{{ curveClock(row.readings[0].at, row.readings[row.readings.length - 1].at) }}</span>
            <strong>温度 {{ row.readings[0].value }}→{{ row.readings[row.readings.length - 1].value }}℃</strong>
            <span>{{ row.readings.length }} 笔</span>
            <ChevronRight class="edit" :size="17" aria-hidden="true" />
          </button>
        </li>
        <li v-else :class="{ fresh: row.id === recordedId, 'temperature-row': row.entry.kind === 'temperature', milestone: row.entry.kind === 'finish' || (row.entry.kind === 'cone' && row.entry.value === '倒了') }">
          <button class="event" aria-haspopup="dialog" @click="editing = row.entry">
            <time :datetime="new Date(row.entry.at).toISOString()">
              <small v-if="localDate(row.entry.at) !== firing.date">{{ localDate(row.entry.at) }}</small>
              {{ clock(row.entry.at) }}
            </time>
            <span class="marker" :class="row.entry.kind">
              <FiringGlyph :kind="row.entry.kind" :open="(row.entry.kind === 'damper' && row.entry.value === '开') || (row.entry.kind === 'door' && row.entry.value === '留缝')" />
            </span>
            <strong>{{ describe(row.entry) }}</strong>
            <PencilLine class="edit" :size="17" />
          </button>
        </li>
      </template>
    </ol>
    <button v-if="count < rows.length" @click="count += PAGE_SIZE">加载更早记录</button>
    <EntryEditor v-if="editing" :entry="editing" :firing-date="firing.date" :busy="busy" :error="error"
      @save="save" @close="editing = undefined" />
    <EntryEditor v-if="backfilling" :firing-date="firing.date" :busy="busy" :error="error"
      :has-ignition="!!ignitionEntry(firing.entries)" :has-finish="!!finishEntry(firing.entries)"
      @insert="insert" @close="backfilling = false" />
  </section>
</template>

<style scoped>
.timeline { border-top: 3px double var(--ink); padding-top: 24px; margin-top: 24px; }
.timeline-heading { margin-bottom: 20px; gap: 6px 12px; flex-wrap: wrap; }
.timeline-heading [role=status] { order: 1; flex-basis: 100%; }
.timeline-heading [role=status]:empty { display: none; }
.timeline-heading .backfill { width: auto; padding-inline: 12px; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.filters button { width: auto; min-height: 44px; }
.filters button[aria-pressed="true"] { background: var(--celadon); color: var(--glaze); border-color: var(--glaze); }
[role=status] { color: var(--ember); }
ol { list-style: none; padding: 0; }
.empty a { margin: 4px; color: var(--ember); }
li { position: relative; border-bottom: 1px solid var(--line); }
.milestone .event { color: var(--ember); background: var(--clay); }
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
.temperature-group { flex-wrap: wrap; min-height: 44px; gap: 2px 8px; font-size: 14px; }
.temperature-group[aria-expanded="true"] .edit { transform: rotate(90deg); }
.edit { flex: none; margin-left: auto; color: var(--muted); }
time { font: 15px var(--meter); color: var(--muted); flex: 0 0 88px; }
time small { display: block; font-size: 12px; }
button { width: 100%; }
@media (max-width: 380px) {
  .event { gap: 6px; font-size: 15px; }
}
</style>
