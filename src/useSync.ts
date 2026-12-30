import { onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import { type Firing } from './lib/firing'
import { applySyncRows, loadSyncRows } from './lib/storage'
import { parseSync } from './lib/syncData'

const TOKEN_KEY = 'kiln-log:sync-token'
const MODE_KEY = 'kiln-log:sync-mode'
const PAIRED_KEY = 'kiln-log:sync-paired'

function preference(key: string) {
  try { return localStorage.getItem(key) ?? '' } catch { return '' }
}

export function useSync(ready: Ref<boolean>, updateFirings: (firings: Firing[]) => void) {
  const token = ref(preference(TOKEN_KEY))
  let mode = token.value ? preference(MODE_KEY) : ''
  const enabled = ref(mode === 'active')
  const state = ref('')
  const notice = ref('')
  const busy = ref(false)
  let paired = preference(PAIRED_KEY) === '1'
  let blocked = false
  let timer: number | undefined
  let request: AbortController | undefined
  let revision = 0

  function setToken(value: string) {
    const next = value.trim()
    if (next === token.value && !blocked) return
    const changed = next !== token.value
    try {
      if (changed) localStorage.removeItem(MODE_KEY)
      if (next) localStorage.setItem(TOKEN_KEY, next)
      else localStorage.removeItem(TOKEN_KEY)
    } catch {
      notice.value = '无法保存同步口令，请检查浏览器存储权限'
      return
    }
    request?.abort()
    request = undefined
    window.clearTimeout(timer)
    busy.value = false
    blocked = false
    if (changed) {
      mode = ''
      enabled.value = false
    }
    token.value = next
    state.value = ''
    notice.value = ''
    void run(false)
  }

  function setMode(next: 'pending' | 'active') {
    mode = next
    enabled.value = next === 'active'
    try { localStorage.setItem(MODE_KEY, next) } catch {
      notice.value = '浏览器未能保存自动同步设置'
    }
  }

  async function run(manual: boolean) {
    if (!ready.value || !token.value || request || (blocked && !manual)) return
    window.clearTimeout(timer)
    blocked = false
    const controller = new AbortController()
    request = controller
    busy.value = true
    if (manual || mode) state.value = '同步中…'
    const attemptRevision = revision
    const first = !enabled.value
    let timeout: number | undefined
    let failure = '本机存储错误，待同步'
    try {
      const firings = await loadSyncRows()
      if (request !== controller) return
      if (!mode && !manual && firings.length) {
        state.value = navigator.onLine ? '等待首次上传' : '离线待同步'
        return
      }
      if (!mode) setMode('pending')
      if (!navigator.onLine) {
        state.value = '离线待同步'
        return
      }

      state.value = '同步中…'
      failure = '接口错误，待同步'
      timeout = window.setTimeout(() => controller.abort(), 20000)
      const response = await fetch('/api/sync', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' },
        body: JSON.stringify({ firings }),
        redirect: 'error',
        signal: controller.signal,
      })
      if (request !== controller) return
      if (response.status === 401) {
        blocked = true
        state.value = '口令不对，当前仅保存在本机'
        return
      }
      if (response.status === 413) {
        state.value = '同步数据超过 2 MB，待同步'
        return
      }
      if (!response.ok) throw new Error()
      const rows = parseSync(await response.json())
      if (!rows) throw new Error()
      if (request !== controller) return
      failure = '本机存储错误，待同步'
      const merged = await applySyncRows(rows)
      if (request !== controller) return
      updateFirings(merged)
      paired = true
      state.value = '已同步 ' + new Date().toLocaleString()
      const count = firings.filter(row => !row.deleted).length
      if (first && count) notice.value = '已上传 ' + count + ' 场烧制，之后自动同步'
      setMode('active')
      try { localStorage.setItem(PAIRED_KEY, '1') } catch { /* This session retains the pairing. */ }
    } catch {
      if (request === controller) {
        state.value = !navigator.onLine ? '离线待同步'
          : controller.signal.aborted ? '接口超时，待同步' : failure
      }
    } finally {
      window.clearTimeout(timeout)
      if (request === controller) {
        request = undefined
        busy.value = false
        if (revision !== attemptRevision) schedule()
      }
    }
  }

  function schedule() {
    if (!token.value || blocked || !mode || request) return
    window.clearTimeout(timer)
    if (!navigator.onLine) {
      state.value = '离线待同步'
      return
    }
    state.value = '待同步'
    timer = window.setTimeout(() => { void run(false) }, 600)
  }

  function localChanged() {
    revision++
    schedule()
  }

  function online() {
    revision++
    void run(false)
  }

  function offline() {
    if (token.value && !blocked) state.value = '离线待同步'
  }

  watch(ready, isReady => { if (isReady) void run(false) })
  // Near-real-time: pull other devices' records every 15s while visible.
  const poll = window.setInterval(() => {
    if (enabled.value && document.visibilityState === 'visible') void run(false)
  }, 15000)
  onMounted(() => {
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
  })
  onUnmounted(() => {
    window.removeEventListener('online', online)
    window.removeEventListener('offline', offline)
    window.clearTimeout(timer)
    window.clearInterval(poll)
    request?.abort()
    request = undefined
  })

  return {
    token, enabled, state, notice, busy, setToken, localChanged,
    syncNow: () => run(true),
    keepDeletions: () => paired || (!!mode && !blocked),
  }
}
