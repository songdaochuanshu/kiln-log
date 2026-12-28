<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ArrowRight, Database, History, Plus, Trash2 } from 'lucide-vue-next'
import { localDate, peak, type Firing } from '../lib/firing'
import BackupActions from './BackupActions.vue'
import KilnArt from './KilnArt.vue'

defineProps<{ firings: Firing[]; busy: boolean; message?: string; backupMessage?: string }>()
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
        <div class="kicker">WOOD FIRING JOURNAL</div>
        <h1>柴烧窑温录</h1>
        <p>记录窑温、风机电压、添柴与闸板动作</p>
      </div>
    </section>

    <section class="new-firing">
      <h2><Plus /> 新建烧制</h2>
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
      <h2><History /> 烧制历史 <small role="status">{{ message || firings.length + ' 次' }}</small></h2>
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
    <footer><Database :size="15" /> 数据仅保存在此浏览器，请定期导出。</footer>
  </main>
</template>

<style scoped>
.hero { position: relative; isolation: isolate; display: flex; align-items: center; min-height: 265px; }
.hero-title { padding: 14px 0 34px; }
.kicker {
  font: bold 11px ui-monospace, monospace; color: var(--ember);
  display: flex; align-items: center; gap: 12px; letter-spacing: .14em;
}
.kicker::before { content: ''; width: 32px; height: 2px; background: currentColor; }
h1 { font: 400 clamp(42px, 11vw, 82px)/1.2 Brush, KaiTi, serif; margin: 14px 0; }
.hero p { font-size: clamp(13px, 2vw, 17px); color: #d4c7b5; letter-spacing: .04em; margin: 0; }
.new-firing, .history { border-top: 1px solid var(--line); padding: 26px 0 32px; }
form { display: grid; gap: 16px; }
label { display: grid; gap: 9px; min-width: 0; font-size: 14px; color: var(--muted); }
input, form button { height: 58px; font-size: 18px; }
form button { margin-top: 4px; }
.history { scroll-margin-top: 12px; }
.first { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; border-left: 3px solid var(--ember); padding-left: 16px; }
.first p { color: var(--muted); margin: 0; line-height: 1.7; }
.first button { color: var(--ember); }
.history h2 { display: flex; }
.history h2 small { font-weight: 400; margin-left: auto; }
article {
  display: grid; align-items: center; grid-template-columns: 1fr 1fr auto;
  gap: 14px 10px; border-bottom: 1px solid var(--line); padding: 18px 0;
}
.summary { min-width: 0; min-height: 48px; display: grid; justify-content: start; gap: 6px; grid-column: span 2; overflow-wrap: anywhere; }
.summary strong { font-size: 19px; }
.peak { font: 14px ui-monospace, monospace; white-space: nowrap; color: var(--muted); }
.resume { color: var(--ember); }
@media (max-width: 400px) {
  article { grid-template-columns: 1fr 1.35fr auto; gap: 10px 6px; }
  article .quiet { padding-inline: 6px; }
  .peak { font-size: 13px; }
}
.delete { color: var(--muted); }
.delete:hover { color: #ff927e; }
footer { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 13px; }
@media (max-width: 620px) {
  .hero { min-height: clamp(235px, 63vw, 320px); align-items: flex-start; }
  .hero-title { padding-top: 30px; }
  .hero p { max-width: 11em; line-height: 1.7; }
}
@media (min-width: 700px) {
  form { grid-template-columns: 1.5fr 1fr .8fr; align-items: end; }
  article { grid-template-columns: 1fr auto 90px 122px auto; gap: 18px; }
  .summary { grid-column: auto; }
  .hero { min-height: clamp(285px, 31vw, 355px); }
  .new-firing, .history { padding: 32px 0 40px; }
}
</style>
