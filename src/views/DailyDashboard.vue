<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateStepper from '@/components/common/DateStepper.vue'
import StrategyCard from '@/components/dashboard/StrategyCard.vue'
import ReplayCard from '@/components/dashboard/ReplayCard.vue'
import DiscoveryCard from '@/components/dashboard/DiscoveryCard.vue'
import ZkfinCard from '@/components/dashboard/ZkfinCard.vue'
import Zkfin2027Card from '@/components/dashboard/Zkfin2027Card.vue'
import {
  getLatestHomeDay,
  loadHomeCard,
  loadHomeDashboard,
  probeHomeCatalogs,
  resolveHomeDefaultDate,
  type DashboardCard,
  type HomeDashboardCards,
} from '@/services/dailyDashboard'
import { loadZkfin2027Card, type Zkfin2027CardData } from '@/services/zkfin2027Card'
import { dataRepository } from '@/data'
import { datasourceConfig } from '@/data/config'
import { zkfinRepository } from '@/data/repository/zkfinRepository'
import { useAppStore } from '@/stores/app'
import { notifyDomainChange, refreshBus } from '@/services/refreshBus'
import { useAutoRefresh } from '@/services/autoRefresh'

const route = useRoute()
const router = useRouter()
const appStore = useAppStore()

function loadingCards(): HomeDashboardCards {
  return {
    strategy: { status: 'loading', hasData: false, data: null },
    replay: { status: 'loading', hasData: false, data: null },
    discovery: { status: 'loading', hasData: false, data: null },
    zkfin: { status: 'loading', hasData: false, data: null },
  }
}

function loadingZkfin2027Card(): DashboardCard<Zkfin2027CardData> {
  return { status: 'loading', hasData: false, data: null }
}

const selectedDate = ref('')
const latestAvailable = ref('')
const cards = ref<HomeDashboardCards>(loadingCards())
const zkfin2027Card = ref<DashboardCard<Zkfin2027CardData>>(loadingZkfin2027Card())
let requestSequence = 0

const allEmpty = computed(() => {
  const list = Object.values(cards.value)
  return list.every((card) => card.status === 'ready' && !card.hasData)
})

const showLatestHint = computed(() =>
  allEmpty.value && !!latestAvailable.value && latestAvailable.value !== selectedDate.value,
)

// 只有 CardShell 实际渲染的卡（非 ready 的骨架/错误或有数据）才占布局位置；
// zkfin2027 卡始终渲染（含空态/错误占位），单独加 1。
const visibleCardCount = computed(() =>
  Object.values(cards.value).filter((card) => card.status !== 'ready' || card.hasData).length + 1,
)

const latestAvailableIso = computed(() => latestAvailable.value
  ? `${latestAvailable.value.slice(0, 4)}-${latestAvailable.value.slice(4, 6)}-${latestAvailable.value.slice(6, 8)}`
  : '')

function validDate(value: unknown): string {
  return typeof value === 'string' && /^\d{8}$/.test(value) ? value : ''
}

function todayCompact(): string {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '')
}

async function loadAll(showSkeleton: boolean, clearCache = false) {
  if (!selectedDate.value) return
  if (clearCache) {
    dataRepository.clearCache()
    if (datasourceConfig.features.zkfin) zkfinRepository.clearCache()
  }
  if (showSkeleton) {
    cards.value = loadingCards()
    zkfin2027Card.value = loadingZkfin2027Card()
  }
  const sequence = ++requestSequence
  const day = selectedDate.value
  const zkfin2027Promise = loadZkfin2027Card(day).then((card) => {
    if (sequence === requestSequence && day === selectedDate.value) {
      zkfin2027Card.value = card
    }
  })
  await Promise.all([
    loadHomeDashboard(day, undefined, (kind, card) => {
      // 每张卡 settle 即写回；快速切日期时旧卡不能覆盖新日期。
      if (sequence === requestSequence && day === selectedDate.value) {
        Object.assign(cards.value, { [kind]: card })
      }
    }),
    zkfin2027Promise,
  ])
}

function changeDate(date: string) {
  if (!validDate(date) || date === selectedDate.value) return
  selectedDate.value = date
  appStore.setDate(date)
  void router.replace({ query: { ...route.query, date } })
  if (datasourceConfig.data.zkfinSource === 'legacy-markdown') autoRefresh.resetBaseline()
  void loadAll(true)
}

function retry(kind: keyof HomeDashboardCards) {
  cards.value[kind] = { status: 'loading', hasData: false, data: null }
  const day = selectedDate.value
  void loadHomeCard(kind, day).then((next) => {
    if (day === selectedDate.value) Object.assign(cards.value, { [kind]: next })
  })
}

function retryZkfin2027() {
  zkfin2027Card.value = loadingZkfin2027Card()
  const day = selectedDate.value
  void loadZkfin2027Card(day).then((next) => {
    if (day === selectedDate.value) zkfin2027Card.value = next
  })
}

function goLatest() {
  if (latestAvailable.value) changeDate(latestAvailable.value)
}

watch(() => route.query.date, (value) => {
  const date = validDate(value)
  if (date && date !== selectedDate.value) changeDate(date)
})

watch(() => refreshBus.manualVersion, (value, previous) => {
  if (value !== previous) void loadAll(false, true)
})
watch(() => refreshBus.homeVersion, (value, previous) => {
  if (value !== previous) void loadAll(false)
})

const autoRefresh = useAutoRefresh('home', (signal) =>
  probeHomeCatalogs(datasourceConfig.refresh.probeCacheBust, signal, selectedDate.value), async () => {
  dataRepository.clearCache()
  if (datasourceConfig.features.zkfin) zkfinRepository.clearCache()
  notifyDomainChange('home')
})

onMounted(async () => {
  const today = todayCompact()
  latestAvailable.value = await getLatestHomeDay()
  const date = resolveHomeDefaultDate({
    queryDate: route.query.date,
    todayHasData: latestAvailable.value === today,
    latestAvailable: latestAvailable.value,
    today,
  })
  selectedDate.value = date
  appStore.setDate(date)
  if (datasourceConfig.data.zkfinSource === 'legacy-markdown') autoRefresh.resetBaseline()
  if (route.query.date !== date) {
    void router.replace({ query: { ...route.query, date } })
  }
  await loadAll(true)
})
</script>

<template>
  <div class="dashboard-page">
    <section class="page-heading">
      <div>
        <p class="eyebrow">DAILY OVERVIEW</p>
        <h1>每日总览</h1>
        <p class="subtitle">策略、回放、发现与 zkfin，一屏查看当天关键变化</p>
      </div>
      <div class="date-tools">
        <button
          class="latest-btn"
          type="button"
          :disabled="!latestAvailable"
          :title="latestAvailableIso ? `切换到最新可用日 ${latestAvailableIso}` : '暂无最新可用日'"
          @click="goLatest"
        >
          最新数据
        </button>
        <DateStepper :model-value="selectedDate" @update:model-value="changeDate" />
      </div>
    </section>

    <div v-if="showLatestHint" class="latest-hint">
      该日暂无数据。
      <button type="button" @click="goLatest">
        最近有数据的日期：{{ latestAvailable.slice(0, 4) }}-{{ latestAvailable.slice(4, 6) }}-{{ latestAvailable.slice(6, 8) }}
      </button>
    </div>

    <section
      v-if="visibleCardCount > 0"
      class="card-grid"
      :class="{ 'card-grid--one': visibleCardCount === 1, 'card-grid--odd': visibleCardCount > 1 && visibleCardCount % 2 === 1 }"
      aria-label="当日数据卡片"
    >
      <StrategyCard :card="cards.strategy" :day="selectedDate" @retry="retry('strategy')" />
      <ReplayCard :card="cards.replay" :day="selectedDate" @retry="retry('replay')" />
      <DiscoveryCard :card="cards.discovery" :day="selectedDate" @retry="retry('discovery')" />
      <ZkfinCard :card="cards.zkfin" :day="selectedDate" @retry="retry('zkfin')" />
      <Zkfin2027Card :card="zkfin2027Card" :day="selectedDate" @retry="retryZkfin2027" />
    </section>

    <section v-if="allEmpty" class="whole-empty">
      <h2>该日暂无数据</h2>
      <p>可切换日期，或前往策略看板查看历史区间统计。</p>
      <router-link to="/strategy?tab=performance">查看区间统计</router-link>
    </section>
  </div>
</template>

<style scoped lang="scss">
.dashboard-page {
  max-width: 1520px;
  margin: 0 auto;
  padding: 28px 24px 48px;
}

.page-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 22px;
}

.eyebrow {
  color: #3b82f6;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 1.6px;
  margin-bottom: 5px;
}

h1 {
  font-size: 28px;
  letter-spacing: -0.4px;
}

.subtitle {
  margin-top: 6px;
  color: #64748b;
  font-size: 13px;
}

.date-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.latest-btn {
  height: 32px;
  padding: 0 13px;
  border: 1px solid #dbe3ef;
  border-radius: 7px;
  background: white;
  color: #475569;
  flex: none;
  white-space: nowrap;
  cursor: pointer;

  &:hover:not(:disabled) {
    color: #2563eb;
    border-color: #93c5fd;
  }

  &:disabled { opacity: 0.45; cursor: not-allowed; }
}

.latest-hint {
  margin-bottom: 16px;
  padding: 10px 14px;
  border: 1px solid #dbeafe;
  border-radius: 10px;
  background: #eff6ff;
  color: #475569;
  font-size: 13px;

  button {
    border: 0;
    background: transparent;
    color: #2563eb;
    cursor: pointer;
    padding: 0 2px;
  }
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
  align-items: stretch;

  &--one { grid-template-columns: minmax(0, 1fr); }
  &--odd > :last-child { grid-column: 1 / -1; }
}

.whole-empty {
  margin-top: 24px;
  padding: 34px;
  text-align: center;
  background: white;
  border: 1px dashed #cbd5e1;
  border-radius: 14px;
  color: #64748b;

  h2 { font-size: 18px; margin-bottom: 8px; }
  p { margin-bottom: 12px; }
}

@media (max-width: 1050px) {
  .card-grid { grid-template-columns: 1fr; }
  .card-grid--odd > :last-child { grid-column: auto; }
  .page-heading { align-items: flex-start; flex-direction: column; }
}

@media (max-width: 640px) {
  .page-heading { gap: 14px; }
  .date-tools {
    width: 100%;
    justify-content: space-between;
    gap: 8px;
  }
  .date-tools :deep(.el-date-editor) { width: 150px; }
}
</style>
