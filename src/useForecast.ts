import { computed, onUnmounted, ref, watch, type ComputedRef } from 'vue'
import { forecast, type Forecast } from './lib/forecast'
import { ignitionEntry, legacyFan, type Entry, type Firing } from './lib/firing'

interface AiResult {
  points: { minutes: number; low: number; high: number }[]
  eta1220: number | null
  eta1240: number | null
  advice: string
  confidence: string
  provider?: string
}

export interface AiForecast extends AiResult {
  anchorAt: number
  current: number
}

export type AiState = 'idle' | 'loading' | 'ready' | 'offline' | 'error'

function recentEntries(entries: Entry[], anchorAt: number) {
  const past = entries.filter(entry => entry.at <= anchorAt)
  // Keep the firing start and at least one temperature within the API's 60-entry limit.
  const reserved = new Set<Entry>()
  const ignition = ignitionEntry(past)
  const temperature = past.filter(entry => entry.kind === 'temperature').at(-1)
  if (ignition) reserved.add(ignition)
  if (temperature) reserved.add(temperature)

  const recent = past.filter(entry => !reserved.has(entry)).slice(reserved.size - 60)
  const selected = new Set([...reserved, ...recent])
  return past.filter(entry => selected.has(entry))
}

export function useForecast(
  active: ComputedRef<Firing | undefined>,
  others: ComputedRef<Firing[]>,
  recording: ComputedRef<boolean>,
) {
  const now = ref(Date.now())
  const ai = ref<AiForecast>()
  const aiState = ref<AiState>('idle')
  const aiUpdatedAt = ref<number>()
  const aiError = ref<string>()
  let debounce: number | undefined
  let controller: AbortController | undefined
  let lastAiRequestAt = 0
  let pendingAi = false

  function cancel() {
    window.clearTimeout(debounce)
    controller?.abort()
    controller = undefined
  }

  const tick = window.setInterval(() => { now.value = Date.now() }, 30000)
  onUnmounted(() => {
    window.clearInterval(tick)
    cancel()
  })

  const local = computed<Forecast | undefined>(() =>
    active.value ? forecast(active.value, others.value, now.value) : undefined)

  async function requestAi(firing: Firing) {
    lastAiRequestAt = Date.now()
    now.value = Date.now()
    const base = local.value
    if (base?.current === undefined) {
      aiState.value = 'idle'
      return
    }

    const request = new AbortController()
    controller = request
    const timeout = window.setTimeout(() => request.abort(), 30000)
    try {
      const response = await fetch(new URL('api/forecast', document.baseURI), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: request.signal,
        body: JSON.stringify({
          entries: recentEntries(firing.entries, base.anchorAt).map(entry => ({
            minutesAgo: (base.anchorAt - entry.at) / 60000,
            kind: entry.kind,
            value: 'value' in entry ? entry.value : undefined,
            fanMode: entry.kind === 'fan' ? (legacyFan(entry) ? 'legacy' : 'voltage') : undefined,
          })),
          local: base.status === 'ready' ? {
            current: base.current,
            ratePer10: base.ratePer10,
            points: base.points.map(({ minutes, low, high }) => ({ minutes, low, high })),
            unsettledReason: base.unsettledReason,
          } : undefined,
        }),
      })
      if (!response.ok) {
        const detail = await response.json().catch(() => undefined) as { error?: string } | undefined
        throw new Error('接口 ' + response.status + (detail?.error ? ' ' + detail.error : ''))
      }
      const data = await response.json() as AiResult
      if (!Array.isArray(data?.points) || data.points.length !== 3
        || !data.points.every((point, i) => point && point.minutes === [10, 15, 30][i]
          && Number.isFinite(point.low) && Number.isFinite(point.high)
          && point.low >= 0 && point.high <= 2000 && point.low <= point.high)) {
        throw new Error('bad forecast')
      }
      if (controller !== request) return
      ai.value = { ...data, anchorAt: base.anchorAt, current: base.current }
      aiState.value = 'ready'
      aiError.value = undefined
      aiUpdatedAt.value = Date.now()
    } catch (error) {
      if (controller === request) {
        aiState.value = navigator.onLine ? 'error' : 'offline'
        aiError.value = error instanceof Error
          ? (error.name === 'AbortError' ? '请求超时' : error.message)
          : String(error)
      }
    } finally {
      window.clearTimeout(timeout)
      if (controller === request) controller = undefined
      if (pendingAi) {
        pendingAi = false
        const current = active.value
        if (current && recording.value) scheduleAi(current, false)
      }
    }
  }

  // Temperature is often logged every ~30s. Calling the AI on every entry
  // hits provider rate limits and gives it no time to settle, so temperature
  // entries are coalesced: at most one AI call per 90s, carrying all entries
  // logged meanwhile. Operations (wood/fan/damper/door) still go at once.
  function scheduleAi(firing: Firing, urgent: boolean) {
    window.clearTimeout(debounce)
    if (controller) { pendingAi = true; return }
    const wait = urgent ? 500 : Math.max(500, 90000 - (Date.now() - lastAiRequestAt))
    aiState.value = 'loading'
    debounce = window.setTimeout(() => { void requestAi(firing) }, wait)
  }

  watch(
    [() => active.value?.id, () => active.value?.entries, recording],
    ([id, entries, isRecording], [previousId, previousEntries]) => {
      const switched = id !== previousId
      const changed = switched || entries !== previousEntries
      if (switched) {
        cancel()
        pendingAi = false
        lastAiRequestAt = 0
        ai.value = undefined
        aiState.value = 'idle'
        aiUpdatedAt.value = undefined
        aiError.value = undefined
      }
      if (!changed && aiState.value !== 'idle') return

      now.value = Date.now()
      const firing = active.value
      if (!firing || local.value?.current === undefined) return
      const modified = changed && !switched
      if (!modified && (!isRecording || local.value.stale)) return
      if (!navigator.onLine) {
        if (!ai.value) aiState.value = 'offline'
        return
      }
      const latest = firing.entries.at(-1)
      const urgent = !modified || latest?.kind !== 'temperature'
      scheduleAi(firing, urgent)
    },
    { immediate: true },
  )

  return { local, ai, aiState, aiUpdatedAt, aiError }
}
