<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { clock, lastWoodTime, type Entry } from '../lib/firing'
import FiringGlyph from './FiringGlyph.vue'

const props = defineProps<{ entries: Entry[] }>()
const now = ref(Date.now())
const lastWood = computed(() => lastWoodTime(props.entries, now.value))
let timer: number

function updateTime() {
  now.value = Date.now()
}

onMounted(() => { timer = window.setInterval(updateTime, 30_000) })
onUnmounted(() => window.clearInterval(timer))
watch(() => props.entries, updateTime)
</script>

<template>
  <p class="last-wood">
    <FiringGlyph kind="wood" aria-hidden="true" />
    <template v-if="lastWood">
      <strong>上次添柴 <time :datetime="new Date(lastWood.at).toISOString()">{{ clock(lastWood.at).slice(0, 5) }}</time></strong>
      <span>· {{ lastWood.minutesAgo }} 分钟前</span>
    </template>
    <strong v-else>还没记添柴</strong>
  </p>
</template>

<style scoped>
.last-wood {
  display: flex; align-items: center; flex-wrap: wrap; gap: 2px 8px; padding: 9px 12px; margin: 0 0 10px;
  background: var(--clay) var(--grain); color: var(--ink); border-left: 3px solid var(--ember);
  border-radius: 4px 3px 5px 3px; line-height: 1.5;
}
.last-wood svg { flex: none; color: var(--ember); }
time { font-family: var(--meter); }
</style>
