import { computed, onUnmounted, ref, watch, type ComputedRef } from 'vue'
import { forecast, type Forecast } from './lib/forecast'
import type { Firing } from './lib/firing'

export interface AiForecast {
  points: { minutes: number; low: number; high: number }[]
  eta1220: number | null
  eta1240: number | null
  advice: string
  confidence: string
  model: string
}

export type AiState = 'idle' | 'loading' | 'ready' | 'error'

/**
 * Local forecast updates instantly on every entry; while recording, each
 * new entry also asks Agnes for an AI forecast through /api/forecast.
 * The local result stays on screen until Agnes answers, and remains the
 * fallback when offline or when Agnes does not respond.
 */
export function useForecast(
  active: ComputedRef<Firing | undefined>,
  others: ComputedRef<Firing[]>,
  recording: ComputedRef<boolean>,
) {
  const now = ref(Date.now())
  const ai = ref<AiForecast>()
  const aiState = ref<AiState>('idle')
  const aiUpdatedAt = ref<number>()
  let debounce: number | undefined
  let controller: AbortController | undefined
  let requestedEntryId: string | undefined

  const tick = window.setInterval(() => { now.value = Date.now() }, 30000)
  onUnmounted(() => {
    window.clearInterval(tick)
    window.clearTimeout(debounce)
    controller?.abort()
  })

  const local = computed<Forecast | undefined>(() =>
    active.value ? forecast(active.value, others.value, now.value) : undefined)

  async function requestAi(firing: Firing, entryId: string) {
    const base = local.value
    if (!base || base.status !== 'ready') return
    controller?.abort()
    controller = new AbortController()
    aiState.value = 'loading'
    const at = Date.now()
    try {
      const response = await fetch('api/forecast', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          name: firing.name.slice(0, 40),
          entries: firing.entries.slice(-60).map(entry => ({
            minutesAgo: Math.max(0, (at - entry.at) / 60000),
            kind: entry.kind,
            value: entry.kind === 'wood' ? undefined : entry.value,
          })),
          local: {
            current: base.current,
            ratePer10: base.ratePer10,
            points: base.points.map(p => ({
              minutes: p.minutes, low: p.low, value: p.value, high: p.high,
            })),
            targets: base.targets,
            unsettledReason: base.unsettledReason,
          },
        }),
      })
      if (!response.ok) throw new Error('forecast ' + response.status)
      const data = await response.json() as AiForecast
      if (requestedEntryId !== entryId) return
      ai.value = data
      aiState.value = 'ready'
      aiUpdatedAt.value = Date.now()
    } catch (reason) {
      if ((reason as Error)?.name === 'AbortError') return
      if (requestedEntryId !== entryId) return
      aiState.value = 'error'
    }
  }

  watch(
    () => [active.value?.id, active.value?.entries.at(-1)?.id, recording.value] as const,
    ([firingId, entryId, isRecording], previous) => {
      now.value = Date.now()
      if (previous && firingId !== previous[0]) {
        ai.value = undefined
        aiState.value = 'idle'
        aiUpdatedAt.value = undefined
        requestedEntryId = undefined
      }
      const firing = active.value
      if (!firing || !isRecording || !entryId || entryId === requestedEntryId) return
      // Opening an old record should not spend an AI call; a fresh entry
      // always does. That is the deal: every record gets a new forecast.
      const lastAt = firing.entries.at(-1)?.at ?? 0
      if (Date.now() - lastAt > 60 * 60000) return
      requestedEntryId = entryId
      window.clearTimeout(debounce)
      debounce = window.setTimeout(() => { void requestAi(firing, entryId) }, 500)
    },
    { immediate: true },
  )

  return { local, ai, aiState, aiUpdatedAt }
}
