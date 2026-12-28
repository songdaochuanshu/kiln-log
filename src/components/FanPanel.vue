<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { legacyFan, type Entry } from '../lib/firing'

const props = defineProps<{ entry?: Extract<Entry, { kind: 'fan' }>; busy: boolean; message?: string }>()
const emit = defineEmits<{ record: [voltage: number] }>()
const preview = ref<number>()
const pending = ref<number>()
const armed = ref(false)
const powered = computed(() => pending.value !== undefined ? pending.value > 0 : armed.value || !!props.entry?.value)
const disabled = computed(() => !powered.value || props.busy || pending.value !== undefined)
const saved = computed(() => props.entry && !legacyFan(props.entry) ? props.entry.value : undefined)
const reading = computed(() => preview.value ?? pending.value ?? (armed.value ? undefined : saved.value))
const digits = computed(() => reading.value === undefined ? '---' : String(reading.value).padStart(3, ' '))
const confirmation = computed(() => !armed.value && pending.value === undefined && preview.value === undefined
  ? props.message : undefined)
const hint = computed(() => {
  if (pending.value !== undefined) return '正在保存…'
  if (preview.value !== undefined) return '松手记录一次'
  if (armed.value) return '已开，请调节电压'
  return powered.value ? '拖动旋钮或点刻度，松手记录一次' : '请先打开电源，再调节电压'
})
// Segments a–g clockwise from the top, with g across the middle.
const segments = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg']
const bars = ['translate(4 0)', 'translate(32 4) rotate(90)', 'translate(32 32) rotate(90)',
  'translate(4 56)', 'translate(5 32) rotate(90)', 'translate(5 4) rotate(90)', 'translate(4 28)']
const scale = Array.from({ length: 45 }, (_, i) => i * 5)
const limit = 135
const degreesPerVolt = 2 * limit / 220
const angle = (value: number) => value * degreesPerVolt - limit
let pointer: { id: number; x: number; y: number; moved: boolean; degrees?: number } | undefined

function cancel() {
  pointer = undefined
  preview.value = undefined
}
onMounted(() => window.addEventListener('resize', cancel))
onUnmounted(() => window.removeEventListener('resize', cancel))
// Keep the chosen setting visible through the write. On failure the stored value is unchanged.
watch(() => props.busy, busy => {
  if (busy || pending.value === undefined) return
  if (props.message) armed.value = false
  pending.value = undefined
})
watch([() => props.entry?.id, saved], () => {
  cancel()
  armed.value = false
})

function power() {
  if (pointer || props.busy || pending.value !== undefined) return
  if (powered.value) commit(0)
  else armed.value = true
}

function adjust(event: PointerEvent) {
  if (!pointer || event.pointerId !== pointer.id) return
  const tap = event.type === 'pointerdown'
  if (!tap && !pointer.moved) {
    // Preserve an exact tap even when the finger shifts a little on release.
    if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 5) return
    pointer.moved = true
  }
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  if (!box.width || !box.height) return
  const x = event.clientX - box.left - box.width / 2
  const y = event.clientY - box.top - box.height / 2
  const radius = Math.hypot(x, y) / box.width
  if (radius < 0.06) return
  let degrees = Math.atan2(x, -y) * 180 / Math.PI
  // Unwrap ±180° so turning past a stop cannot jump to the opposite end.
  if (pointer.degrees !== undefined) {
    degrees += 360 * Math.round((pointer.degrees - degrees) / 360)
  } else if (Math.abs(degrees) > limit + 5) return
  pointer.degrees = degrees
  const volts = (degrees + limit) / degreesPerVolt
  // Number taps select major marks, tick taps select minor marks, drags use whole volts.
  const step = !tap ? 1 : radius >= 0.37 ? 20 : radius >= 0.30 ? 5 : 1
  preview.value = Math.max(0, Math.min(220, Math.round(volts / step) * step))
}

function begin(event: PointerEvent) {
  if (disabled.value || pointer || !event.isPrimary || event.button !== 0) return
  const dial = event.currentTarget as HTMLElement
  dial.setPointerCapture(event.pointerId)
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
  adjust(event)
}

function finish(event: PointerEvent) {
  if (event.pointerId !== pointer?.id) return
  if (event.type === 'pointerup') {
    adjust(event)
    pointer = undefined
    commit()
  } else cancel()
}

function key(event: KeyboardEvent) {
  if (disabled.value || pointer) return
  const value = reading.value ?? 0
  const keys: Record<string, number> = {
    ArrowRight: value + 1, ArrowUp: value + 1, ArrowLeft: value - 1, ArrowDown: value - 1,
    Home: 0, End: 220,
  }
  if (!(event.key in keys)) return
  event.preventDefault()
  preview.value = Math.min(220, Math.max(0, keys[event.key]))
}

function commit(value = preview.value) {
  if (pointer || value === undefined) return
  if (!disabled.value) {
    pending.value = value
    emit('record', value)
  }
  preview.value = undefined
}
</script>

<template>
  <div class="panel">
    <div class="model">DMD-4000W <span>AC 0–220V</span></div>
    <div class="controls">
      <div class="meter">
        <svg viewBox="0 0 154 78" role="img" :aria-label="reading === undefined ? '电压未设置' : '输出电压 ' + reading + 'V'">
          <g v-for="(digit, i) in digits" :key="i" :transform="'translate(' + (9 + 39*i) + ' 8) skewX(-3)'">
            <polygon v-for="(bar, j) in bars" :key="j" :transform="bar"
              points="0,2.5 2.5,0 21,0 23.5,2.5 21,5 2.5,5"
              :class="{ lit: digit === '-' ? j === 6 : digit !== ' ' && segments[Number(digit)]?.includes('abcdefg'[j]) }" />
          </g>
          <text class="lit" x="127" y="67">V</text>
        </svg>
        输出电压
      </div>
      <div class="power">
        <span :class="{ active: powered }">开</span>
        <button role="switch" aria-label="风机电源" :aria-checked="powered" :disabled="busy" @click="power">
          <span>Ⅰ</span><span>O</span>
        </button>
        <span :class="{ active: !powered }">关</span>
      </div>
    </div>
    <div class="dial" role="slider" :tabindex="disabled ? -1 : 0" :aria-disabled="disabled"
      aria-label="风机电压调节" aria-valuemin="0" aria-valuemax="220"
      :aria-valuenow="reading ?? 0" :aria-valuetext="reading === undefined ? '未设置' : reading + 'V'"
      @pointerdown="begin" @pointermove="adjust" @pointerup="finish" @pointercancel="finish"
      @lostpointercapture="finish" @keydown="key" @keyup="commit()" @blur="commit()">
      <svg viewBox="-150 -150 300 300" aria-hidden="true">
        <g v-for="value in scale" :key="value" :transform="'rotate(' + angle(value) + ')'">
          <path :d="value % 20 ? 'M0 -92 V-100' : 'M0 -92 V-109'"
            stroke="currentColor" :stroke-width="value % 20 ? 1.5 : 3" />
          <text v-if="value % 20 === 0" :transform="'translate(0 -126) rotate(' + -angle(value) + ')'"
            y="5" text-anchor="middle" fill="currentColor">{{ value }}</text>
        </g>
      </svg>
      <div class="knob">
        <div v-if="reading !== undefined" class="index" :style="{ transform: 'rotate(' + angle(reading) + 'deg)' }"></div>
      </div>
      <strong>电压调节</strong>
    </div>
  </div>
  <small class="hint">
    <span class="active" role="status">{{ confirmation }}</span>
    <span v-if="!confirmation">{{ hint }}</span>
  </small>
</template>

<style scoped>
.panel {
  position: relative; padding: 16px 12px 0; color: #e4e2d7; user-select: none;
  border: 2px solid #080909; border-radius: 12px; text-align: center;
  background: repeating-linear-gradient(0deg, #ffffff04 0 1px, transparent 1px 3px),
    linear-gradient(125deg, #313435, #111314 57%, #1c1f20);
  box-shadow: inset 0 2px 2px #fff3, inset 0 -4px 6px #000a, 0 4px 8px #0005;
}
.panel::before, .panel::after {
  content: ''; position: absolute; left: 12px; right: 12px; height: 12px;
  --screw: radial-gradient(circle, #161617 23%, #aaa 26%, #535455 48%, #000 66%, transparent 70%);
  background: var(--screw) left / 12px 12px no-repeat, var(--screw) right / 12px 12px no-repeat;
  pointer-events: none;
}
.panel::before { top: 12px; }
.panel::after { bottom: 12px; }
.model { display: flex; justify-content: space-evenly; font: bold 14px monospace; letter-spacing: 1px; }
.controls { display: flex; justify-content: space-evenly; align-items: center; margin: 12px auto 0; max-width: 350px; }
.meter, .power, .dial strong { font-weight: 700; letter-spacing: .12em; }
.meter { width: 63%; }
.meter svg {
  display: block; width: 100%; margin-bottom: 7px; border-radius: 5px; border: 6px solid #0b0a0a;
  background: radial-gradient(#350505, #170404); box-shadow: inset 0 3px 6px #000, 0 2px 2px #ffffff38;
  fill: #461012; font: bold 22px monospace;
}
.lit { fill: #ff4737; filter: drop-shadow(0 0 3px #ff0000); }
.power { font-size: 14px; color: var(--muted); }
.active { color: var(--ember); font-weight: 750; }
.power button {
  display: grid; gap: 0; margin: 4px auto; padding: 0; width: 52px; height: 78px;
  border: 5px solid #080808; border-radius: 6px; color: #fff6df; font: bold 20px Arial;
  background: linear-gradient(#fd433c, #b3100c 55%, #740401);
  box-shadow: inset 0 6px 2px #ff9c8555, inset 0 -2px 2px #0009, 0 2px 2px #fff4;
}
.power button[aria-checked=true] {
  background: linear-gradient(#9a0b03, #ff2b0b 46%, #ff6442);
  box-shadow: inset 0 3px 4px #620202, inset 0 -7px 2px #ad0a05, 0 0 15px #ff150b66;
}
.dial {
  position: relative; width: 100%; max-width: 350px; aspect-ratio: 1; margin: 0 auto;
  cursor: grab; touch-action: none; border-radius: 50%; -webkit-user-select: none;
}
.dial:active { cursor: grabbing; }
.dial[aria-disabled=true] { cursor: default; touch-action: pan-y; }
.dial > * { pointer-events: none; }
.dial svg { display: block; width: 100%; font: bold 16px Arial; }
.dial strong { position: absolute; bottom: 9%; left: 0; right: 0; }
.knob {
  position: absolute; inset: 22%; border: 2px solid #050606; border-radius: 50%;
  background: repeating-conic-gradient(#18191a 0 2deg, #4b4b4c 2deg 3deg, #101011 3deg 5deg);
  box-shadow: 0 8px 12px #000d, inset 0 3px 4px #fff5, inset 0 -6px 8px #000c;
}
.knob::before {
  content: ''; position: absolute; inset: 8%; border: 2px solid #a9a9a7; border-radius: 50%;
  background: repeating-radial-gradient(circle, transparent 0 1px, #0001 1px 2px),
    conic-gradient(#8a8a86, #f3f0e9 14%, #999992 26%, #55565a 37%, #dfded9 52%, #777876 67%, #fff 84%, #8a8a86);
  box-shadow: 0 3px 5px #000a, inset 0 0 6px #0008;
}
.index { position: absolute; inset: 0; }
.index::before {
  content: ''; position: absolute; top: 1%; left: 48%; width: 4%; height: 34%; border-radius: 3px;
  background: #e72b11; box-shadow: 0 0 0 2px #271916, 1px 1px 3px #fff;
}
.hint { display: block; text-align: center; margin-top: 10px; }
</style>
