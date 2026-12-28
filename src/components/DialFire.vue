<script setup lang="ts">
import { angle } from '../useVoltageDial'

defineProps<{ volts: number; adjusting: boolean }>()
const arc = 'M-61.52 61.52 A87 87 0 1 1 61.52 61.52'
</script>

<template>
  <g>
    <defs>
      <radialGradient id="dial-light">
        <stop stop-color="#ffdf92" />
        <stop offset=".42" stop-color="#ff7224" stop-opacity=".7" />
        <stop offset="1" stop-color="#ff5010" stop-opacity="0" />
      </radialGradient>
    </defs>
    <g :stroke-dasharray="volts + ' 220'" fill="none" stroke-linecap="round">
      <path :d="arc" pathLength="220" stroke="#ff541b" stroke-width="14" :opacity=".12 + .24 * volts / 220" />
      <path :d="arc" pathLength="220" stroke="#ff882e" stroke-width="6" />
      <path :d="arc" pathLength="220" stroke="#ffe29b" stroke-width="2" />
    </g>
    <g :transform="'rotate(' + angle(volts) + ') translate(0 -87)'">
      <circle r="4" fill="#fff1ba" />
      <g v-if="adjusting" :transform="'scale(' + (.65 + .35 * volts / 220) + ')'">
        <circle r="24" fill="url(#dial-light)" />
        <path class="lick" fill="#ffba55" d="M-8 2C-8-6 1-7-4-17 8-11 1-7 8-9Q10 3 0 4Z"/>
        <circle r="3" fill="#fffad1" />
      </g>
    </g>
  </g>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .lick { animation: flick .28s ease-in-out alternate 3; }
  @keyframes flick { to { transform: skewX(14deg) scaleY(.68); } }
}
</style>
