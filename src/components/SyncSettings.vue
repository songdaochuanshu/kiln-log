<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ token: string; enabled: boolean; busy: boolean; state: string; notice: string }>()
const emit = defineEmits<{ save: [token: string]; sync: [] }>()
const draft = ref(props.token)
watch(() => props.token, token => { draft.value = token })
</script>

<template>
  <section class="settings" aria-labelledby="sync-settings-title">
    <h2 id="sync-settings-title">设置</h2>
    <form @submit.prevent="emit('save', draft)">
      <label for="sync-token">同步口令</label>
      <input id="sync-token" v-model="draft" type="password" autocomplete="off"
        spellcheck="false" autocapitalize="off">
      <button type="submit">保存口令</button>
    </form>
    <button v-if="token" class="sync-action" :class="{ primary: !enabled }"
      :disabled="busy || draft.trim() !== token" @click="emit('sync')">
      {{ enabled ? '立即同步' : '上传本地数据到云端' }}
    </button>
    <div v-if="state || notice" class="sync-status" role="status">
      <div v-if="state">{{ state }}</div>
      <div v-if="notice">{{ notice }}</div>
    </div>
  </section>
</template>

<style scoped>
.settings { padding: 24px 0; border-top: 1px solid var(--ink); }
form { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; }
label { grid-column: 1 / -1; color: var(--muted); }
input { width: 100%; min-width: 0; min-height: 48px; padding: 8px; font-size: 16px; }
.sync-action { margin-top: 12px; max-width: 100%; }
.sync-status { margin-top: 8px; color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
</style>
