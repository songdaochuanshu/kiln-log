<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

const production = import.meta.env.PROD
const state = ref<'checking' | 'ready' | 'unknown'>('checking')
const online = ref(navigator.onLine)
let timer: number

function check() {
  online.value = navigator.onLine
  state.value = 'checking'
  window.clearTimeout(timer)
  timer = window.setTimeout(() => { state.value = 'unknown' }, 12000)
  navigator.serviceWorker.controller?.postMessage('check-kiln-cache')
}

function receive(event: MessageEvent) {
  if (event.source !== navigator.serviceWorker.controller || event.data?.type !== 'kiln-cache') return
  window.clearTimeout(timer)
  state.value = event.data.complete ? 'ready' : 'unknown'
}

onMounted(() => {
  if (!production) return
  if (!('serviceWorker' in navigator)) {
    state.value = 'unknown'
    return
  }
  const worker = navigator.serviceWorker
  worker.addEventListener('controllerchange', check)
  worker.addEventListener('message', receive)
  window.addEventListener('online', check)
  window.addEventListener('offline', check)
  window.addEventListener('pageshow', check)
  check()
  worker.register('./sw.js').then(registration => {
    registration.update().catch(() => {})
    window.setInterval(() => registration.update().catch(() => {}), 60000)
  }).catch(() => {
    if (!worker.controller) state.value = 'unknown'
  })
  // A new version took over: reload once so the page actually runs it.
  let reloading = false
  worker.addEventListener('controllerchange', () => {
    if (reloading || !worker.controller) return
    reloading = true
    window.location.reload()
  })
})

onUnmounted(() => {
  window.clearTimeout(timer)
  navigator.serviceWorker?.removeEventListener('controllerchange', check)
  navigator.serviceWorker?.removeEventListener('message', receive)
  window.removeEventListener('online', check)
  window.removeEventListener('offline', check)
  window.removeEventListener('pageshow', check)
})
</script>

<template>
  <small v-if="production" role="status" :class="state">
    <template v-if="state === 'ready'">{{ online ? '离线可用' : '离线使用中' }}</template>
    <template v-else-if="state === 'checking'">检查离线缓存…</template>
    <template v-else>离线未就绪，请联网刷新</template>
  </small>
</template>

<style scoped>
small { display: flex; align-items: center; gap: 6px; font-size: 12px; }
small::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.ready { color: var(--glaze); }
.unknown { color: var(--ember); }
</style>
