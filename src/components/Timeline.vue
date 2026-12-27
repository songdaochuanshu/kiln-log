<script setup lang="ts">
import { computed, ref } from 'vue'
import { Fan, ListOrdered, Logs, PanelTop, Thermometer } from 'lucide-vue-next'
import { clock, describe, localDate, type Firing } from '../lib/firing'

const props = defineProps<{ firing: Firing }>()
const icons = { fan: Fan, wood: Logs, damper: PanelTop, temperature: Thermometer }
const count = ref(30)
const recent = computed(() => props.firing.entries.slice(-count.value).reverse())
</script>

<template>
  <section class="timeline">
    <h2><ListOrdered /> 事件时间线</h2>
    <p v-if="!recent.length" class="empty">记录温度或点按一次操作，时间会自动记下。</p>
    <ol v-else>
      <li v-for="(entry, index) in recent" :key="firing.entries.length - index">
        <time :datetime="new Date(entry.at).toISOString()">
          <small v-if="localDate(entry.at) !== firing.date">{{ localDate(entry.at) }}</small>
          {{ clock(entry.at) }}
        </time>
        <component :is="icons[entry.kind]" :size="20" :class="entry.kind" />
        <strong>{{ describe(entry) }}</strong>
      </li>
    </ol>
    <button v-if="recent.length < firing.entries.length" @click="count += 30">加载更早记录</button>
  </section>
</template>

<style scoped>
.timeline { border-top: 1px solid var(--line); padding-top: 24px; margin-top: 24px; }
ol { list-style: none; padding: 0; }
li { display: flex; align-items: center; gap: 18px; min-height: 54px; border-bottom: 1px solid #302c28; }
time { font: 15px ui-monospace, monospace; color: var(--muted); min-width: 88px; }
time small { display: block; font-size: 12px; }
button { width: 100%; }
</style>
