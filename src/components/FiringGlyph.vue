<script setup lang="ts">
import type { Entry } from '../lib/firing'

defineProps<{ kind: Entry['kind']; open?: boolean }>()
</script>

<template>
  <svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.9"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <g v-if="kind === 'wood'">
      <path d="m5 18 17-6q5-2 7 3t-3 7L9 28M12 20l9-3m-5 6 8-3"/>
      <path d="M12 22q2 5-4 6c-6 1-8-10-2-10q5-1 6 4ZM6 22l2 2"/>
      <path d="M7 17C1 17 0 9 5 8l14-5q6-1 6 8M5 8q5 0 5 7m4-6 5-2"/>
    </g>
    <g v-else-if="kind === 'damper'">
      <path d="M3 28h26M6 28l1-16h18l1 16M10 12V5h12v7"/>
      <path v-if="open" d="M4 16h24m-12 9v-6m-3 3 3-3 3 3"/>
      <path v-else fill="currentColor" d="M10 16h12l.5 12h-13Z"/>
    </g>
    <g v-else-if="kind === 'door'">
      <path d="M4 29h24M7 29V12a9 9 0 0 1 18 0v17"/>
      <path v-if="open" d="M8 12a9 9 0 0 1 13-7v21L8 29Zm8 5v2"/>
      <path v-else d="M9 28V12a7 7 0 0 1 14 0v16m-5-11v2"/>
    </g>
    <g v-else-if="kind === 'fan'" fill="currentColor" stroke="none">
      <circle cx="16" cy="16" r="3"/>
      <path v-for="i in 3" :key="i" :transform="'rotate(' + i * 120 + ' 16 16)'"
        d="M12 14C7 7 13 1 20 2c6 1 6 7 2 7q-5 0-6 3Z" />
    </g>
    <g v-else-if="kind === 'cone'"><path d="M16 4 24 26H8Z"/><path d="M16 12v6"/></g>
    <g v-else-if="kind === 'finish'"><circle cx="16" cy="16" r="10"/><path d="M16 10v6l4 3"/></g>
    <path v-else-if="kind === 'ignition'" d="M16 3C17 11 25 12 25 20a9 9 0 0 1-18 0c0-5 3-8 5-10 0 4 1 5 2 6 3-4 3-8 2-13Z"/>
    <path v-else fill="currentColor" stroke="none"
      d="M14 30C5 28 2 17 8 10c-1 5 2 7 3 7C8 10 18 8 15 1c10 5 4 13 9 16l2-6c5 11-1 18-8 19 4-4 3-8-1-12 0 4-7 7-3 12Z"/>
  </svg>
</template>
