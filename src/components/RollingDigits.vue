<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ digits: string }>()
const previous = ref(props.digits)
watch(() => props.digits, (_, old) => { previous.value = old })
</script>

<template>
  <span class="wheels" :class="{ down: Number(digits) < Number(previous) }" aria-hidden="true">
    <!-- Key from the units column so crossing 999 keeps the other wheels aligned. -->
    <span v-for="(digit, index) in digits" :key="digits.length - index" class="window">
      <span :key="digit" class="wheel" :class="{ turn: previous.at(index - digits.length) !== digit }"
        :style="{ animationDuration: 145 + 22 * index + 'ms' }">
        <span class="old">{{ previous.at(index - digits.length) }}</span>{{ digit }}
      </span>
    </span>
  </span>
</template>

<style scoped>
.wheels { display: inline-flex; line-height: 1.1; vertical-align: middle; pointer-events: none; }
.window { width: 1ch; overflow: hidden; }
.wheel { position: relative; display: block; }
.old { display: none; }
@media (prefers-reduced-motion: no-preference) {
  .turn { animation: roll ease-out; }
  .turn .old { display: block; position: absolute; bottom: 100%; }
  .down .turn { animation-name: reverse-roll; }
  .down .old { top: 100%; bottom: auto; }
  @keyframes roll { from { transform: translateY(100%); } }
  @keyframes reverse-roll { from { transform: translateY(-100%); } }
}
</style>
