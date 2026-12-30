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
import ForecastVerification from './components/ForecastVerification.vue'
import Timeline from './components/Timeline.vue'
import SyncSettings from './components/SyncSettings.vue'

const {
  active, recording, status, saving, firings, message, error, reminders, stoke, missedWood,
  dismissReminders, dismissMissedWood, backfillMissedWood, start, record, insert, revise, restore, discard, saveForecast, sync,
} = useLog()
const { token, enabled, busy: syncBusy, state: syncState, notice: syncNotice, setToken, syncNow } = sync
const others = computed(() => firings.value.filter(f => f.id !== active.value?.id))
const { local: localForecast, ai, aiState, aiUpdatedAt, aiError, now } = useForecast(active, others, recording, saveForecast)
const chartForecast = computed(() => {
  const agnes = ai.value
  if (agnes && aiState.value === 'ready') {
    return {
      anchorAt: agnes.anchorAt, current: agnes.current,
      points: agnes.points.map(p => ({
        at: agnes.anchorAt + p.minutes * 60000, low: p.low, high: p.high,
        value: Math.round((p.low + p.high) / 2),
      })),
    }
  }
  const local = localForecast.value
  if (local?.status === 'ready' && local.current !== undefined) {
    return { anchorAt: local.anchorAt, current: local.current, points: local.points }
  }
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
      :backup-message="message.backup" :cloud-enabled="enabled"
      @start="start" @discard="discard" @restore="restore">
      <template #settings>
        <SyncSettings :token="token" :enabled="enabled" :busy="syncBusy" :state="syncState"
          :notice="syncNotice" @save="setToken" @sync="syncNow" />
      </template>
    </FiringHome>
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
      <small v-if="syncState" role="status">{{ syncState }}</small>
      <div :class="{ workspace: recording }">
        <Recorder v-if="recording" :key="active.id" :firing="active" :busy="saving > 0" :message="message.recorder"
          :fan-message="message.fan" :local-forecast="localForecast" :ai="ai"
          :ai-state="aiState" :ai-updated-at="aiUpdatedAt" :ai-error="aiError" :reminders="reminders" :stoke="stoke"
          :missed-wood="missedWood" :now="now" @record="record" @dismiss-reminders="dismissReminders"
          @dismiss-missed-wood="dismissMissedWood" @backfill-missed-wood="backfillMissedWood" />
        <div class="review">
          <CurvePanel :recorded-id="message.entryId" :firing="active" :others="others" :now="now" :recording="recording"
            :forecast="chartForecast" :forecast-source="aiState === 'ready' ? 'Agnes' : '本机模型'"
            :busy="saving > 0" @error="error = $event" />
          <ForecastVerification v-if="!recording" :firing="active" :now="now" />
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
