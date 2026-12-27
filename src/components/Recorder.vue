<script setup lang="ts">
import { computed } from 'vue'
import { Fan, Logs, PanelTopClose, PanelTopOpen } from 'lucide-vue-next'
import TemperaturePad from './TemperaturePad.vue'
import { latest, type Action, type Firing } from '../lib/firing'

const props = defineProps<{ firing: Firing }>()
defineEmits<{ record: [action: Action, reset?: () => void] }>()
const fan = computed(() => latest(props.firing, 'fan')?.value)
const damper = computed(() => latest(props.firing, 'damper')?.value)
</script>

<template>
  <section class="recorder" aria-label="窑边记录">
    <TemperaturePad :last="latest(firing, 'temperature')?.value"
      @submit="(value, reset) => $emit('record', { kind: 'temperature', value }, reset)" />
    <div class="quick">
      <button class="wood" @click="$emit('record', { kind: 'wood' })"><Logs /> 添柴</button>
      <button v-for="value in (['开', '关'] as const)" :key="value" :aria-pressed="damper === value"
        @click="$emit('record', { kind: 'damper', value })">
        <PanelTopOpen v-if="value === '开'" /><PanelTopClose v-else />闸板{{ value }}
      </button>
    </div>
    <div class="row">
      <h2><Fan /> 风机档位</h2>
      <small>{{ fan === undefined ? '未设置' : fan === 0 ? '已关闭' : fan + ' 档' }}</small>
    </div>
    <div class="fan">
      <button v-for="value in [0, 1, 2, 3, 4, 5]" :key="value" :aria-pressed="fan === value"
        @click="$emit('record', { kind: 'fan', value })">{{ value || '关' }}</button>
    </div>
  </section>
</template>

<style scoped>
.quick, .fan { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.quick { padding: 18px 0 22px; }
.quick button { min-height: 84px; flex-direction: column; padding-inline: 0; font-size: 18px; }
.wood { background: #4a2817; color: #ffb474; border: 1px solid #965024; }
.fan { margin-top: 12px; }
.fan button { font-size: 21px; padding-inline: 0; min-height: 56px; }
button[aria-pressed=true] { box-shadow: inset 0 0 0 2px var(--ember); color: var(--ember); background: #372219; }
@media (min-width: 365px) { .fan { grid-template-columns: repeat(6, 1fr); } }
</style>
