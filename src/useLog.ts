import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { describe, lastUpdate, type Action, type Entry, type Firing } from './lib/firing'
import { append, createFiring, loadFirings, newId, removeFiring, reviseEntry } from './lib/storage'

type NoticeArea = 'home' | 'recorder' | 'fan' | 'timeline'

export function useLog() {
  const firings = shallowRef<Firing[]>([])
  const status = ref<'loading' | 'ready' | 'unavailable'>('loading')
  const route = ref(location.hash)
  const message = ref<Partial<Record<NoticeArea, string>>>({})
  const error = ref('')
  const saving = ref(0)
  const active = computed(() => firings.value.find(f => f.id === route.value.split('/')[1]))
  const recording = computed(() => route.value.startsWith('#record/'))
  let timer: number

  function notify(area: NoticeArea, text: string) {
    window.clearTimeout(timer)
    message.value = { [area]: text }
    timer = window.setTimeout(() => { message.value = {} }, 1800)
  }

  function navigate() {
    message.value = {}
    route.value = location.hash
    if (location.hash !== '#history') window.scrollTo(0, 0)
  }

  function noCache() {
    error.value = '离线缓存不可用，请保持网络连接。'
  }

  onMounted(async () => {
    window.addEventListener('hashchange', navigate)
    window.addEventListener('offline-unavailable', noCache)
    try {
      firings.value = (await loadFirings()).sort((a, b) => lastUpdate(b) - lastUpdate(a))
      status.value = 'ready'
    } catch {
      status.value = 'unavailable'
    }
  })

  onUnmounted(() => {
    window.removeEventListener('hashchange', navigate)
    window.removeEventListener('offline-unavailable', noCache)
    window.clearTimeout(timer)
  })

  async function save(write: () => Promise<void>) {
    if (!saving.value) error.value = ''
    message.value = {}
    saving.value++
    try {
      await write()
    } catch (reason) {
      message.value = {}
      error.value = reason instanceof Error && reason.message.includes('已删除')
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

  function record(action: Action, onSaved?: () => void) {
    const firing = active.value
    if (!firing || !recording.value) return
    const entry = { ...action, id: newId(), at: Date.now() }
    return save(async () => {
      replaceFiring(await append(firing.id, entry))
      onSaved?.()
      if (active.value?.id !== firing.id) return
      if (entry.kind === 'fan') notify('fan', '已记录 · ' + describe(entry))
      else notify('recorder', describe(entry) + ' · 已保存')
    })
  }

  function revise(entryId: string, replacement: Entry | null, onSaved: () => void) {
    const firing = active.value
    if (!firing || saving.value) return
    return save(async () => {
      replaceFiring(await reviseEntry(firing.id, entryId, replacement))
      onSaved()
      if (active.value?.id === firing.id) notify('timeline', replacement ? '已保存修改' : '已删除记录')
    })
  }

  function discard(firing: Firing) {
    if (!window.confirm('删除「' + firing.name + '」和其中的全部记录？此操作无法撤销。')) return
    return save(async () => {
      await removeFiring(firing.id)
      firings.value = firings.value.filter(f => f.id !== firing.id)
      notify('home', '已删除烧制')
    })
  }

  return { active, recording, status, saving, firings, message, error, start, record, revise, discard }
}
