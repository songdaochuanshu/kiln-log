<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { Download, FileSpreadsheet, ImageDown, Share2, X } from 'lucide-vue-next'
import { download, exportCsv, poster } from '../lib/export'
import type { Firing } from '../lib/firing'

const props = defineProps<{ firing: Firing; other?: Firing; busy: boolean }>()
const emit = defineEmits<{ error: [message: string] }>()
const dialog = ref<HTMLDialogElement>()
const pending = ref(false)
const image = shallowRef<File>()
const url = ref('')
const shareable = ref(false)
const failed = ref(false)

function clear() {
  URL.revokeObjectURL(url.value)
  image.value = undefined
  url.value = ''
  failed.value = false
}
onBeforeUnmount(clear)

function saveCsv() {
  try {
    exportCsv(props.firing)
  } catch {
    emit('error', 'CSV 导出失败，请重试。')
  }
}

async function createImage() {
  pending.value = true
  try {
    const { firing, other } = props
    const file = await poster(firing, other)
    if (!dialog.value) return
    if (props.busy || firing !== props.firing || other !== props.other) {
      emit('error', '记录或对比曲线已变化，请重新生成长图。')
      return
    }
    image.value = file
    url.value = URL.createObjectURL(file)
    try {
      shareable.value = navigator.canShare?.({ files: [file] }) ?? false
    } catch {
      shareable.value = false
    }
    dialog.value.showModal()
  } catch {
    clear()
    emit('error', '长图生成失败，请重试或导出 CSV。')
  } finally {
    pending.value = false
  }
}

function saveImage() {
  if (!image.value) return
  try {
    download(image.value, image.value.name)
  } catch {
    failed.value = true
  }
}

async function share() {
  if (!image.value) return
  try {
    await navigator.share({ files: [image.value] })
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) failed.value = true
  }
}
</script>

<template>
  <div class="actions">
    <button :disabled="busy || !firing.entries.length" @click="saveCsv">
      <FileSpreadsheet :size="19" /> 导出 CSV
    </button>
    <button :disabled="busy || !firing.entries.length || pending" @click="createImage">
      <ImageDown :size="19" />{{ pending ? '绘制中…' : '曲线长图' }}
    </button>
  </div>
  <small v-if="firing.entries.length > 18">CSV 含全部 {{ firing.entries.length }} 笔。长图含完整曲线和最近 18 笔。</small>
  <dialog ref="dialog" aria-label="曲线长图" @close="clear">
    <div class="row">
      <strong>曲线长图</strong>
      <button class="icon-button" aria-label="关闭" @click="dialog?.close()"><X /></button>
    </div>
    <div class="preview"><img v-if="url" :src="url" alt="本次烧制曲线与最近记录"></div>
    <p v-if="failed" role="alert">操作失败，请尝试长按或右键保存图片。</p>
    <div v-if="image" class="actions">
      <button class="primary" @click="saveImage"><Download :size="18" /> 保存图片</button>
      <button v-if="shareable" @click="share"><Share2 :size="18" /> 分享</button>
    </div>
  </dialog>
</template>

<style scoped>
.actions { margin-top: 18px; display: flex; gap: 10px; }
.actions button { flex: 1; font-size: 15px; padding-inline: 4px; }
small { display: block; margin-top: 8px; }
dialog { max-height: 90dvh; overflow: auto; overscroll-behavior: contain; width: min(95%, 460px); border-radius: 12px; color: inherit; background: #28241f; border: 1px solid var(--line); }
dialog::backdrop { background: #000b; }
.preview { overflow: auto; max-height: 58vh; }
img { width: 100%; display: block; }
</style>
