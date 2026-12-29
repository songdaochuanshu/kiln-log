<script setup lang="ts">
import { useVisibleMotion } from '../useVisibleMotion'
import { clock, localDate, type Entry } from '../lib/firing'
import { maturity, type kilnHeat } from '../lib/kilnHeat'

defineProps<{
  reading: Extract<Entry, { kind: 'temperature' }>
  heat: ReturnType<typeof kilnHeat>
  date: string
  last: boolean
}>()
const { scene, visible } = useVisibleMotion()
</script>

<template>
  <div class="witness">
    <svg ref="scene" :class="{ paused: !visible }" viewBox="0 0 200 120" aria-hidden="true">
      <defs>
        <radialGradient id="kiln-wall" cy=".7" r=".68">
          <stop stop-color="#ffac3d" />
          <stop offset=".52" stop-color="#df4814" />
          <stop offset="1" stop-color="#601b12" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="kiln-tongue" x2="0" y2="1">
          <stop stop-color="#ef4921" /><stop offset=".55" stop-color="#ff9226" />
          <stop offset="1" stop-color="var(--fire)" />
        </linearGradient>
        <linearGradient id="ash-glaze" x2=".85" y2=".4">
          <stop stop-color="#ffeba4" /><stop offset=".36" stop-color="#a6bc8b" />
          <stop offset=".82" stop-color="#45695c" /><stop offset="1" stop-color="#334e42" />
        </linearGradient>
      </defs>

      <!-- A low brick vault, with the draft running across the shelf. -->
      <path fill="#181715" d="M10 102Q32 9 104 7T192 104Z"/>
      <g fill="none" stroke="#835338" stroke-width="1.4">
        <path d="M9 96Q34 6 103 6Q171 5 192 97M16 96Q40 15 103 15T185 96"/>
        <path d="M23 61l7 4m9-28 6 5m14-22 5 7M81 9l3 8m19-11v9m23-6-3 8m25 1-4 8m24 10-7 6m22 19-7 3"/>
      </g>
      <g v-if="heat.intensity" :key="reading.id + '-' + reading.value">
        <ellipse cx="102" cy="60" rx="97" ry="58" fill="url(#kiln-wall)" :opacity=".22 + .78 * heat.intensity"/>
        <g :transform="'translate(0 99) scale(1 ' + (.24 + .76 * heat.intensity) + ')'">
          <path class="back" fill="url(#kiln-tongue)"
            d="M21 0C47-13 25-32 65-54Q54-42 61-34C66-62 108-50 117-86Q126-60 97-43C134-64 134-35 158-66C160-41 128-29 145-21Q170-42 180-36Q163-29 177 1Z"/>
          <path class="front" fill="var(--fire)"
            d="M22 2C46-10 48-14 49-33Q56-31 55-19C76-52 91-26 101-61Q111-37 94-27C137-13 142-43 150-39Q139-15 145-14Q172-33 180-21L164 2Z"/>
          <path class="ash" d="M37-24l6-5m42-19 2-3m49-7 5-4m21 37 4-6M74-73l3-1" stroke="#ffe6a4" stroke-width="2.6" stroke-linecap="round"/>
        </g>
      </g>

      <!-- Pierced fire witness with a bare foot and an incised ear of grain. -->
      <g transform="rotate(8 105 98)">
        <path fill="#67341e" stroke="#271711" stroke-width="2" d="M74 101V34L86 23H120L132 35V101Z"/>
        <path fill="#c47743" stroke="var(--fire)" stroke-width="1.6" fill-rule="evenodd"
          d="M74 98L73 34L85 23H116L127 35L126 99ZM94 35a6 6 0 1 0 12 0a6 6 0 1 0-12 0"/>
        <circle cx="100" cy="35" r="5.4" fill="#281812" stroke="#e8ae66"/>
        <path fill="url(#ash-glaze)" :opacity="heat.intensity"
          d="M74 43Q89 48 101 44T126 43V78Q118 71 116 79C111 95 105 76 107 72Q102 68 98 79T87 76Q84 66 80 72L74 78Z"/>
        <path d="M98 85Q95 65 109 49M101 62l-9-11m7 17 14-11m-16 18L84 60m14 20 13-11"
          fill="none" stroke="#472e1c" stroke-width="2.1" stroke-linecap="round"/>
        <g v-if="reading.value >= maturity.low" fill="#fff3bf">
          <path d="M74 44Q89 50 108 44Q86 53 78 49L77 68Z"/>
          <path class="bead" d="M112 70Q105 85 111 86T112 70"/>
          <path d="M82 53l2 8 1-8 7-1-7-1-1-6-2 6-5 1Z"/>
        </g>
      </g>
      <path fill="#301f18" stroke="#ae653a" d="M9 100L55 94L87 101L148 96L189 101L179 110L35 112Z"/>
      <path fill="none" stroke="var(--fire)" stroke-width="2" d="M18 100l39-5 24 6m15 1 50-5 21 2m-134 5 17-2m76 4 24-3"/>
      <path fill="#d59159" d="M50 110l14-4 8 3zm36 5 14-3 24 1zm52-7 25-4 3 3Z"/>
    </svg>
    <div class="notes" aria-live="polite" aria-atomic="true">
      <span>{{ last ? '末次' : '回看' }} ·
        <template v-if="localDate(reading.at) !== date">{{ localDate(reading.at) }}</template>
        {{ clock(reading.at) }}
      </span>
      <strong>{{ reading.value }}<small> °C</small></strong>
      <b>{{ heat.name }}<template v-if="heat.falling"> · 回落</template></b>
      <span>火照示意 · {{ heat.caption }}</span>
    </div>
  </div>
</template>

<style scoped>
.witness {
  display: grid; grid-template-columns: minmax(0, 210px) minmax(47%, auto); align-items: center;
  justify-content: center; gap: 10px; padding: 0 4px 12px;
}
svg { display: block; width: 100%; }
.notes { font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
strong { display: block; font: bold clamp(28px, 7vw, 34px)/1.25 var(--meter); color: #fff6d9; }
small { font-size: 16px; color: inherit; }
b { display: block; font: bold 17px/1.5 var(--serif); color: var(--fire); letter-spacing: .07em; }
@media (prefers-reduced-motion: no-preference) {
  .back { animation: draw-in .93s ease-in-out 4; }
  .front { animation: draw-in .64s ease-in-out reverse 5; }
  .ash { animation: drift 1.65s ease-out 2; }
  .bead { transform-origin: 112px 70px; animation: pool 1.9s ease-out; }
  svg.paused * { animation-play-state: paused; }
  @keyframes draw-in {
    28% { transform: skewX(-7deg) scaleY(.76); }
    63% { transform: skewX(4deg) scaleY(1.06); }
    81% { transform: skewX(-3deg) scaleY(.93); }
  }
  @keyframes drift {
    from { opacity: 0; transform: translate(-18px, 24px); }
    52% { opacity: 1; }
    to { opacity: 0; transform: translate(12px, -22px); }
  }
  @keyframes pool { from { transform: scaleY(.15); } }
}
</style>
