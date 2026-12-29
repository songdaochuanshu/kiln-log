<script setup lang="ts">
import { useVisibleMotion } from '../useVisibleMotion'

defineProps<{ effect: 'embers' | 'draft' | 'off' }>()
const { scene, visible } = useVisibleMotion()
</script>

<template>
  <svg ref="scene" viewBox="-29 -30 58 60" width="58" height="60" aria-hidden="true"
    :class="{ paused: !visible }" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
    <g v-if="effect === 'embers'" class="embers">
      <path fill="#da511d" stroke="none" d="M-17 6Q-25 0-18-11Q-18-3-12-3Q-7-17-13-23Q3-16 0-5L8-13Q13 4 0 8Z"/>
      <path stroke="#ffa323" d="M-9 4Q-13 0-8-8Q-8-4-5-5M-22-10l-1-3M2-17l3-4"/>
    </g>
    <g v-else-if="effect === 'draft'" class="draft">
      <path pathLength="1" d="M-27 7C-16 7-17-23 0-23S16-7 11-3Q6 0 5-6"/>
      <path pathLength="1" d="M-24 13Q-8 31 11 20Q23 14 27-3"/>
    </g>
    <path v-else class="off" d="M-23-10Q-24-23-10-23H10Q23-23 23-9V8Q23 23 9 23H-8Q-23 23-23 9Z"/>
  </svg>
</template>

<style scoped>
svg { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: none; }
svg > * { opacity: 0; }
@media (prefers-reduced-motion: no-preference) {
  .embers { animation: kindle 1s ease-out .12s; }
  svg > .draft { opacity: 1; }
  .draft path { stroke-dasharray: 1; animation: flow 1s ease-in-out .1s both; }
  .draft path + path { animation-delay: .25s; }
  .off { animation: settle .8s ease-out .1s; }
  svg.paused * { animation-play-state: paused; }
  @keyframes kindle {
    from { transform: translate(3px, 9px) scale(.45); }
    36% { opacity: .98; transform: translate(1px, -2px) skewX(-10deg); }
    to { transform: translate(9px, -18px) scale(.55); }
  }
  @keyframes flow {
    from { stroke-dashoffset: 1; }
    to { stroke-dashoffset: -1; }
  }
  @keyframes settle {
    from { transform: scale(1.15); }
    48% { opacity: 1; }
    to { transform: scale(.78); }
  }
}
</style>
