<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ArrowRight, Database, Plus, Trash2 } from 'lucide-vue-next'
import { localDate, peak, type Firing } from '../lib/firing'
import BackupActions from './BackupActions.vue'
import KilnArt from './KilnArt.vue'

defineProps<{ firings: Firing[]; busy: boolean; message?: string; backupMessage?: string; cloudEnabled?: boolean }>()
defineEmits<{ start: [name: string, date: string]; discard: [firing: Firing]; restore: [firings: Firing[]] }>()
const name = ref('')
const nameInput = ref<HTMLInputElement>()
const date = ref(localDate())
const history = ref<HTMLElement>()

onMounted(() => {
  if (location.hash === '#history') history.value?.scrollIntoView()
})
</script>

<template>
  <main>
    <section class="hero">
      <KilnArt />
      <div class="hero-title">
        <h1 aria-label="柴烧窑温录"><span>柴烧</span><span>窑温录</span></h1>
        <span class="seal" aria-hidden="true">火记</span>
      </div>
    </section>

    <section class="new-firing">
      <h2>新建烧制</h2>
      <form @submit.prevent="$emit('start', name, date)">
        <label>烧制名称
          <input ref="nameInput" v-model="name" placeholder="例如：春分 · 第一窑" required maxlength="40"
            pattern=".*\S.*" autocomplete="off">
        </label>
        <label>烧制日期
          <input v-model="date" type="date" required max="9999-12-31">
        </label>
        <button class="primary" :disabled="busy" type="submit">开始记录 <ArrowRight /></button>
      </form>
    </section>

    <section id="history" ref="history" class="history">
      <h2>烧制历史 <small role="status">{{ message || firings.length + ' 窑' }}</small></h2>
      <div v-if="!firings.length" class="first">
        <p>还没有烧制记录。新建后，随时可以从这里接着记。</p>
        <button class="quiet" @click="nameInput?.focus()"><Plus :size="18" />为第一窑取名</button>
      </div>
      <BackupActions :busy="busy" :empty="!firings.length" :message="backupMessage" @restore="$emit('restore', $event)" />
      <article v-for="firing in firings" :key="firing.id">
        <a :href="'#view/' + firing.id" class="summary">
          <strong>{{ firing.name }}</strong>
          <small>{{ firing.date }}　·　{{ firing.entries.length }} 笔</small>
        </a>
        <span class="peak">峰值 {{ peak(firing) ?? '—' }} °C</span>
        <a class="quiet" :href="'#view/' + firing.id">查看</a>
        <a class="quiet resume" :href="'#record/' + firing.id">继续记录</a>
        <button class="icon-button delete" :aria-label="'删除' + firing.name" :disabled="busy"
          @click="$emit('discard', firing)"><Trash2 :size="20" /></button>
      </article>
    </section>
    <slot name="settings" />
    <footer><Database :size="15" /> {{ cloudEnabled ? '记录先保存到本机，请定期导出备份。' : '数据仅保存在此浏览器，请定期导出。' }}</footer>
  </main>
</template>

<style scoped>
.hero {
  position: relative; isolation: isolate; display: flex; align-items: center;
  min-height: clamp(210px, 31vw, 350px); overflow: hidden;
  border-bottom: 3px double var(--ink);
}
.hero-title { display: flex; align-items: center; gap: 12px; }
h1 { font: 400 clamp(46px, 7.2vw, 84px)/1.08 Brush, KaiTi, var(--serif); }
.seal {
  writing-mode: vertical-rl; transform: rotate(4deg); border-radius: 3px 1px 4px 2px;
  font: 400 clamp(15px, 1.65vw, 21px)/1 Brush, KaiTi, var(--serif);
  padding: 4px 2px; color: var(--bg); background: var(--ember) var(--grain);
  outline: 1px solid var(--ember); outline-offset: 2px;
}
.new-firing, .history { padding: 24px 0; }
.new-firing { border-bottom: 1px solid var(--ink); }
h2 { display: flex; }
h2::before { content: ''; width: 5px; height: 1em; transform: skewY(-14deg); background: var(--ember); }
.history h2::before { background: var(--glaze); }
form { display: grid; gap: 16px; }
label { display: grid; gap: 4px; min-width: 0; font-size: 14px; color: var(--muted); }
input, form button { height: 54px; font-size: 18px; }
input { background: transparent; border: 0; border-radius: 0; border-bottom: 1px solid var(--ink); padding-inline: 2px; }
form button { margin-top: 6px; }
.history { scroll-margin-top: 12px; }
.first { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; border-left: 3px solid var(--ember); padding-left: 16px; }
.first p { color: var(--muted); margin: 0; line-height: 1.7; }
.first button { color: var(--ember); }
.history h2 small { font-weight: 400; margin-left: auto; }
article {
  display: grid; align-items: center; grid-template-columns: 1fr 1fr auto;
  gap: 14px 10px; border-bottom: 1px solid var(--line); padding: 18px 0;
}
.summary { min-width: 0; min-height: 48px; display: grid; justify-content: start; gap: 6px; grid-column: span 2; overflow-wrap: anywhere; }
.summary strong { font: bold 20px var(--serif); }
.peak { font: 14px var(--meter); white-space: nowrap; color: var(--muted); }
.resume { color: var(--glaze); border-color: #769b8f; background: var(--celadon) var(--grain); }
@media (max-width: 400px) {
  article { grid-template-columns: 1fr 1.35fr auto; gap: 10px 6px; }
  article .quiet { padding-inline: 6px; }
  .peak { font-size: 13px; }
}
.delete { color: var(--muted); }
.delete:hover { color: var(--ember); }
footer { margin-top: 16px; display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 13px; }
@media (max-width: 640px) {
  .hero { min-height: clamp(190px, 52vw, 310px); }
  .hero-title { position: relative; margin-left: 2%; }
  h1 { writing-mode: vertical-rl; font-size: clamp(40px, 11vw, 66px); letter-spacing: .04em; }
  h1 span { display: block; }
  .seal { position: absolute; bottom: 0; right: 13%; font-size: clamp(13px, 3vw, 17px); }
}
@media (min-width: 700px) {
  form { gap: 28px; grid-template-columns: 1.5fr 1fr minmax(160px, .8fr); align-items: end; }
  article { grid-template-columns: 1fr auto 90px 122px auto; gap: 18px; }
  .summary { grid-column: auto; }
  .new-firing, .history { padding: 32px 0 40px; }
}
</style>
