import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { describe, finishEntry, lastUpdate, type Action, type Entry, type Firing } from './lib/firing'
import {
  append, confirmMissedWood, createFiring, loadFirings, newId, removeFiring, restoreFirings, reviseEntry, storeForecastSnapshot,
} from './lib/storage'
import type { ForecastSnapshot } from './lib/forecastVerification'
import type { MissedWoodReminder, NodeReminder, StokeReminder } from './lib/reminders'
import { useSync } from './useSync'

type NoticeArea = 'backup' | 'home' | 'recorder' | 'fan' | 'timeline'

export function useLog() {
  const firings = shallowRef<Firing[]>([])
  const status = ref<'loading' | 'ready' | 'unavailable'>('loading')
  const route = ref(location.hash)
  const message = ref<Partial<Record<NoticeArea, string>> & { entryId?: string }>({})
  const error = ref('')
  const reminders = shallowRef<NodeReminder[]>([])
  const stoke = shallowRef<StokeReminder>()
  const missedWood = shallowRef<MissedWoodReminder>()
  const saving = ref(0)
  const active = computed(() => firings.value.find(f => f.id === route.value.split('/')[1]))
  const recording = computed(() => route.value.startsWith('#record/'))
  const sync = useSync(computed(() => status.value === 'ready'), merged => {
    const current = new Map(firings.value.map(firing => [firing.id, firing]))
    firings.value = merged.map(firing => {
      const previous = current.get(firing.id)
      return previous && JSON.stringify(previous) === JSON.stringify(firing) ? previous : firing
    }).sort((a, b) => lastUpdate(b) - lastUpdate(a))
  })
  watch(active, firing => {
    if (firing && finishEntry(firing.entries, Date.now())) {
      dismissReminders()
      dismissMissedWood()
    }
  })
  let timer: number

  function notify(area: NoticeArea, text: string, entryId?: string) {
    window.clearTimeout(timer)
    message.value = { [area]: text, entryId }
    timer = window.setTimeout(() => { message.value = {} }, 1800)
  }

  function dismissReminders() {
    reminders.value = []
    stoke.value = undefined
  }

  function navigate() {
    message.value = {}
    dismissReminders()
    dismissMissedWood()
    route.value = location.hash
    if (location.hash !== '#history') window.scrollTo(0, 0)
  }

  onMounted(async () => {
    window.addEventListener('hashchange', navigate)
    try {
      firings.value = (await loadFirings()).sort((a, b) => lastUpdate(b) - lastUpdate(a))
      status.value = 'ready'
    } catch {
      status.value = 'unavailable'
    }
  })

  onUnmounted(() => {
    window.removeEventListener('hashchange', navigate)
    window.clearTimeout(timer)
  })

  async function save(write: () => Promise<void>) {
    if (!saving.value) error.value = ''
    message.value = {}
    saving.value++
    try {
      await write()
      sync.localChanged()
    } catch (reason) {
      message.value = {}
      error.value = reason instanceof Error && /已删除|已被修改|已点火|已驻火/.test(reason.message)
        ? reason.message : '保存失败，请检查浏览器存储权限和剩余空间后重试。'
    } finally {
      saving.value--
    }
  }

  function start(name: string, date: string) {
    if (!name.trim() || !date || saving.value) return
    return save(async () => {
      const firing = await createFiring(name.trim(), date)
      replaceFiring(firing)
      location.hash = 'record/' + firing.id
    })
  }

  function replaceFiring(updated: Firing) {
    firings.value = [updated, ...firings.value.filter(f => f.id !== updated.id)]
      .sort((a, b) => lastUpdate(b) - lastUpdate(a))
  }

  async function saveForecast(id: string, snapshot: ForecastSnapshot) {
    try {
      const forecastSnapshots = await storeForecastSnapshot(id, snapshot)
      if (forecastSnapshots) {
        // Keep the entry array intact so storing a forecast never requests another one.
        firings.value = firings.value.map(firing => firing.id === id ? { ...firing, forecastSnapshots } : firing)
      }
    } catch {
      error.value ||= '预测快照保存失败，请检查浏览器存储空间。'
    }
  }

  function record(action: Action, onSaved?: () => void, usedPrediction = false) {
    const firing = active.value
    if (!firing || !recording.value || saving.value) return
    const entry = { ...action, id: newId(), at: Date.now() }
    return save(async () => {
      const prediction = entry.kind === 'temperature'
        ? { used: usedPrediction, others: firings.value.filter(other => other.id !== firing.id) }
        : undefined
      const result = await append(firing.id, entry, 'live', prediction)
      replaceFiring(result.firing)
      onSaved?.()
      if (active.value?.id !== firing.id || !recording.value) return
      if (result.reminders.length) reminders.value = [...reminders.value, ...result.reminders]
      if (result.missedWood) {
        missedWood.value = result.missedWood
        stoke.value = undefined
      } else if (result.stoke || entry.kind === 'wood') {
        stoke.value = result.stoke
      }
      if (entry.kind === 'wood') dismissMissedWood()
      if (entry.kind === 'fan') notify('fan', '已记录 · ' + describe(entry), entry.id)
      else notify('recorder', describe(entry) + ' · 已保存', entry.id)
    })
  }

  function dismissMissedWood() {
    missedWood.value = undefined
  }

  function backfillMissedWood() {
    const firing = active.value
    const prompt = missedWood.value
    if (!firing || !prompt || saving.value) return
    return save(async () => {
      const result = await confirmMissedWood(firing.id, prompt)
      replaceFiring(result.firing)
      if (active.value?.id !== firing.id || !recording.value) return
      dismissMissedWood()
      stoke.value = undefined
      notify('recorder', result.entry ? '已补记 · 添柴' : '这条补记提示已失效', result.entry?.id)
    })
  }

  /** Backfill a missed entry at a past time; storage keeps entries sorted. */
  function insert(action: Action, at: number, onSaved?: () => void) {
    const firing = active.value
    if (!firing || saving.value) return
    const entry = { ...action, id: newId(), at }
    return save(async () => {
      const result = await append(firing.id, entry, 'backfill')
      replaceFiring(result.firing)
      onSaved?.()
      if (active.value?.id === firing.id) {
        notify('timeline', '已补记 · ' + describe(entry), entry.id)
      }
    })
  }

  function revise(original: Entry, replacement: Entry | null, onSaved: () => void) {
    const firing = active.value
    if (!firing || saving.value) return
    return save(async () => {
      replaceFiring(await reviseEntry(firing.id, original, replacement))
      onSaved()
      if (active.value?.id === firing.id) notify('timeline', replacement ? '已保存修改' : '已删除记录')
    })
  }

  function restore(firingsToAdd: Firing[]) {
    if (saving.value) return
    return save(async () => {
      const { added, all } = await restoreFirings(firingsToAdd)
      firings.value = all.sort((a, b) => lastUpdate(b) - lastUpdate(a))
      notify('backup', '已恢复 ' + added + ' 次烧制，跳过 ' + (firingsToAdd.length - added) + ' 次。')
    })
  }

  function discard(firing: Firing) {
    if (!window.confirm('删除「' + firing.name + '」和其中的全部记录？此操作无法撤销。')) return
    return save(async () => {
      await removeFiring(firing.id, sync.keepDeletions())
      firings.value = firings.value.filter(f => f.id !== firing.id)
      notify('home', '已删除烧制')
    })
  }

  return {
    active, recording, status, saving, firings, message, error, reminders, stoke, missedWood,
    dismissReminders, dismissMissedWood, backfillMissedWood, start, record, insert, revise, restore, discard, saveForecast, sync,
  }
}
