<script setup lang="ts">
import { ref } from 'vue'
import { Download, Upload } from 'lucide-vue-next'
import { backupFile, readBackup } from '../lib/backup'
import { download } from '../lib/export'
import { clock, localDate, type Firing } from '../lib/firing'
import { loadFirings } from '../lib/storage'

defineProps<{ busy: boolean; empty: boolean; message?: string }>()
const emit = defineEmits<{ restore: [firings: Firing[]] }>()
const picker = ref<HTMLInputElement>()
const reading = ref(false)
const notice = ref('')

async function backup() {
  reading.value = true
  try {
    // Another tab may have written since this history page was opened.
    const firings = await loadFirings()
    if (!firings.length) {
      notice.value = '本机已没有烧制记录，请刷新页面。'
      return
    }
    const now = Date.now()
    download(backupFile(firings), 'kiln-log-' + localDate(now) + '-' + clock(now).replaceAll(':', '') + '.json')
    notice.value = '已请求下载 ' + firings.length + ' 次烧制，请检查下载文件。'
  } catch {
    notice.value = '备份失败，请检查浏览器存储和下载权限。'
  } finally {
    reading.value = false
  }
}

async function restore(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  reading.value = true
  notice.value = ''
  try {
    const firings = readBackup(await file.text())
    if (!firings.length) notice.value = '备份中没有烧制记录。'
    else if (picker.value && window.confirm('备份含 ' + firings.length + ' 次烧制。仅补回本机缺少的烧制，已有相同 ID 的整窑跳过。继续恢复？')) {
      emit('restore', firings)
    }
  } catch {
    notice.value = '文件无效，请选择完整的窑温录 JSON 备份。'
  } finally {
    reading.value = false
  }
}
</script>

<template>
  <section aria-label="本机备份">
    <div>
      <button :disabled="busy || reading || empty" @click="backup"><Download :size="18" />备份全部</button>
      <button :disabled="busy || reading" @click="picker?.click()"><Upload :size="18" />恢复备份</button>
      <input ref="picker" type="file" hidden accept=".json,application/json" @change="restore">
    </div>
    <small role="status">{{ message || notice || 'JSON 保留每一窑的全部记录。恢复时跳过已有烧制。' }}</small>
  </section>
</template>

<style scoped>
section { margin-top: 16px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
div { display: flex; gap: 10px; margin-bottom: 8px; }
button { flex: 1; max-width: 180px; padding-inline: 4px; }
button:first-child { color: var(--glaze); border: 1px solid #73998d; background: var(--celadon); }
</style>
