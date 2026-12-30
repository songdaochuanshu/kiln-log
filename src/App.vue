<script setup lang="ts">
import { computed } from 'vue'
import { ArrowLeft, Database, History, PencilLine, X } from 'lucide-vue-next'
import { useLog } from './useLog'
import { useForecast } from './useForecast'
import KilnMark from './components/KilnMark.vue'
import OfflineStatus from './components/OfflineStatus.vue'
import FiringHome from './components/FiringHome.vue'
import Recorder from './components/Recorder.vue'
import CurvePanel from './components/CurvePanel.vue'
import Timeline from './components/Timeline.vue'

const { active, recording, status, saving, firings, message, error, start, record, insert, revise, restore, discard } = useLog()
const others = computed(() => firings.value.filter(f => f.id !== active.value?.id))
const { local: localForecast, ai, aiState, aiUpdatedAt } = useForecast(active, others, recording)
const chartForecast = computed(() => {
  const local = localForecast.value
  if (!local || local.status !== 'ready') return undefined
  const points = ai.value && aiState.value === 'ready'
    ? ai.value.points.map(p => ({
        at: local.anchorAt + p.minutes * 60000, low: p.low, high: p.high,
        value: Math.round((p.low + p.high) / 2),
      }))
    : local.points.map(p => ({ at: p.at, low: p.low, high: p.high, value: p.value }))
  return { anchorAt: local.anchorAt, current: local.current ?? 0, points }
})
</script>

<template>
  <div class="shell">
    <header class="masthead">
      <div class="identity">
        <a class="brand" href="#home" aria-label="窑温录首页">
          <KilnMark /> KILN LOG
        </a>
        <OfflineStatus />
      </div>
      <span v-if="active" class="storage">
        <Database :size="16" />{{ saving ? '正在保存…' : '本机存储' }}
      </span>
      <a v-else-if="status === 'ready'" class="history-link" href="#history">
        <History :size="19" /> 烧制历史
      </a>
    </header>
    <main v-if="status === 'loading'" class="empty">正在读取本机记录…</main>
    <main v-else-if="status === 'unavailable'" class="empty">
      无法打开本机数据库，请允许浏览器存储数据后刷新页面。
    </main>
    <FiringHome v-else-if="!active" :firings="firings" :busy="saving > 0" :message="message.home"
      :backup-message="message.backup" @start="start" @discard="discard" @restore="restore" />
    <main v-else :key="active.id">
      <div class="session-heading">
        <a href="#home" class="icon-button" aria-label="返回首页"><ArrowLeft /></a>
        <div>
          <h1>{{ active.name }}</h1>
          <small>{{ active.date }}　·　{{ active.entries.length }} 笔</small>
        </div>
        <a v-if="recording" class="quiet" :href="'#view/' + active.id">查看记录</a>
        <a v-else class="primary" :href="'#record/' + active.id"><PencilLine :size="18" />继续记录</a>
      </div>
      <div :class="{ workspace: recording }">
        <Recorder v-if="recording" :firing="active" :busy="saving > 0" :message="message.recorder"
          :fan-message="message.fan" :local-forecast="localForecast" :ai="ai"
          :ai-state="aiState" :ai-updated-at="aiUpdatedAt" @record="record" />
        <div class="review">
          <CurvePanel :recorded-id="message.entryId" :firing="active" :others="others"
            :forecast="chartForecast"
            :busy="saving > 0" @error="error = $event" />
          <Timeline :recorded-id="message.entryId" :firing="active" :recording="recording"
            :busy="saving > 0" :error="error" :message="message.timeline"
            @revise="revise" @insert="insert" />
        </div>
      </div>
    </main>
    <aside v-if="error" role="alert" class="toast failure">
      {{ error }}<button aria-label="关闭提示" @click="error = ''"><X /></button>
    </aside>
  </div>
</template>
