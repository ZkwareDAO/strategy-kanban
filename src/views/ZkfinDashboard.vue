<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DateStepper from '@/components/common/DateStepper.vue'
import AssetOverview from '@/components/zkfin/AssetOverview.vue'
import AnalysisRiskPortfolio from '@/components/zkfin/AnalysisRiskPortfolio.vue'
import { zkfinRepository } from '@/data/repository/zkfinRepository'
import { datasourceConfig } from '@/data/config'
import { useAppStore } from '@/stores/app'
import { notifyDomainChange, refreshBus } from '@/services/refreshBus'
import { useAutoRefresh } from '@/services/autoRefresh'
import { compactToIso, isoToCompact } from '@/services/zkfinDashboard'
import type { ZkfinDailyRow, ZkfinDayBundle, ZkfinPortfolio } from '@/models/zkfin'

const route = useRoute()
const router = useRouter()
const appStore = useAppStore()
const enabled = datasourceConfig.features.zkfin

const selectedDate = ref('')
const latestAvailable = ref('')
const rows = ref<ZkfinDailyRow[]>([])
const loading = ref(false)
const loaded = ref(false)
const baseError = ref('')
const dayError = ref('')
const activeTab = ref<'overview' | 'analysis'>('overview')
const bundle = ref<ZkfinDayBundle>({
  summary: null,
  analysis: null,
  risks: [],
  portfolios: [],
  debts: [],
})
const previousPortfolios = ref<ZkfinPortfolio[]>([])
let requestSequence = 0
let baseRequestSequence = 0

const currentIso = computed(() => selectedDate.value ? compactToIso(selectedDate.value) : '')
const currentRow = computed(() => rows.value.find((row) => row.date === currentIso.value) ?? null)
const bundleErrors = computed(() => Object.entries(bundle.value.errors ?? {}))
const isEmpty = computed(() => loaded.value && !loading.value &&
  !baseError.value && !dayError.value && bundleErrors.value.length === 0 &&
  !currentRow.value && !bundle.value.summary && !bundle.value.analysis &&
  bundle.value.risks.length === 0 && bundle.value.portfolios.length === 0 && bundle.value.debts.length === 0)

function normalizeDate(value: unknown): string {
  if (typeof value !== 'string') return ''
  if (/^\d{8}$/.test(value)) return value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return isoToCompact(value)
  return ''
}

function latestFromRows(): string {
  return rows.value.at(-1) ? isoToCompact(rows.value.at(-1)!.date) : ''
}

async function loadBaseData() {
  const sequence = ++baseRequestSequence
  const [catalogResult, dailyResult] = await Promise.allSettled([
    zkfinRepository.getCatalog(),
    zkfinRepository.getDailySummaries(),
  ])
  if (sequence !== baseRequestSequence) return
  baseError.value = dailyResult.status === 'rejected'
    ? (dailyResult.reason instanceof Error ? dailyResult.reason.message : '每日汇总读取失败')
    : ''
  if (dailyResult.status === 'fulfilled') {
    rows.value = [...dailyResult.value].sort((a, b) => a.date.localeCompare(b.date))
  }
  if (catalogResult.status === 'fulfilled') {
    latestAvailable.value = catalogResult.value.at(-1)?.day ?? latestFromRows()
  } else {
    latestAvailable.value = latestFromRows()
  }
  if (!latestAvailable.value) latestAvailable.value = latestFromRows()
}

async function loadDay(showLoading = true) {
  if (!selectedDate.value || !enabled) return
  const sequence = ++requestSequence
  const day = selectedDate.value
  const iso = compactToIso(day)
  if (showLoading) loading.value = true
  dayError.value = ''
  try {
    const [dayBundle, previousRows] = await Promise.all([
      zkfinRepository.getDayBundle(day),
      Promise.resolve(rows.value.filter((row) => row.date < iso).at(-1) ?? null),
    ])
    let beforePortfolios: ZkfinPortfolio[] = []
    if (previousRows) {
      beforePortfolios = await zkfinRepository.getPortfolios(isoToCompact(previousRows.date))
        .catch(() => [])
    }
    if (sequence !== requestSequence || day !== selectedDate.value) return
    bundle.value = dayBundle
    previousPortfolios.value = beforePortfolios
    loaded.value = true
    await scrollToHash()
  } catch (reason) {
    if (sequence === requestSequence) {
      dayError.value = reason instanceof Error ? reason.message : '当日数据读取失败'
    }
  } finally {
    if (sequence === requestSequence) {
      loading.value = false
      loaded.value = true
    }
  }
}

async function refreshCurrent(clearCache = false) {
  if (!enabled) return
  if (clearCache) zkfinRepository.clearCache()
  await loadBaseData()
  if (selectedDate.value) await loadDay(false)
}

function changeDate(date: string) {
  const normalized = normalizeDate(date)
  if (!normalized || normalized === selectedDate.value) return
  selectedDate.value = normalized
  appStore.setDate(normalized)
  void router.replace({ query: { ...route.query, date: normalized }, hash: route.hash })
  void loadDay()
}

async function switchTab(tab: 'overview' | 'analysis') {
  activeTab.value = tab
  const hash = tab === 'analysis' ? (route.hash || '#analysis') : ''
  await router.replace({ query: { ...route.query, tab }, hash })
  if (tab === 'analysis') await scrollToHash()
}

async function scrollToHash() {
  if (activeTab.value !== 'analysis') return
  const id = route.hash === '#risk' ? 'risk' : route.hash === '#analysis' ? 'analysis' : ''
  if (!id) return
  await nextTick()
  document.getElementById(id)?.scrollIntoView({ block: 'start' })
}

watch(() => route.query.date, (value) => {
  const date = normalizeDate(value)
  if (date && date !== selectedDate.value) changeDate(date)
})

watch(() => route.hash, (hash) => {
  if (hash === '#analysis' || hash === '#risk') {
    activeTab.value = 'analysis'
    void scrollToHash()
  }
})

watch(() => route.query.tab, (tab) => {
  if (tab === 'analysis') activeTab.value = 'analysis'
})

watch(() => refreshBus.manualVersion, (value, previous) => {
  if (value !== previous) void refreshCurrent(true)
})
watch(() => refreshBus.zkfinVersion, (value, previous) => {
  if (value !== previous) void refreshCurrent(false)
})

useAutoRefresh(
  'zkfin',
  (signal) => zkfinRepository.getCatalogProbe(datasourceConfig.refresh.probeCacheBust, signal),
  async () => {
    zkfinRepository.clearCache()
    notifyDomainChange('zkfin')
  },
  enabled,
)

onMounted(async () => {
  if (!enabled) {
    loaded.value = true
    return
  }
  if (route.hash === '#analysis' || route.hash === '#risk' || route.query.tab === 'analysis') {
    activeTab.value = 'analysis'
  }
  await loadBaseData()
  const requested = normalizeDate(route.query.date) || normalizeDate(appStore.date)
  selectedDate.value = requested || latestAvailable.value
  if (selectedDate.value) {
    appStore.setDate(selectedDate.value)
    if (route.query.date !== selectedDate.value) {
      void router.replace({ query: { ...route.query, date: selectedDate.value }, hash: route.hash })
    }
    await loadDay()
  } else {
    loaded.value = true
  }
})
</script>

<template>
  <div class="zkfin-page">
    <section class="page-heading">
      <div>
        <p class="eyebrow">ZKFIN WORKSPACE</p>
        <h1>zkfin 看板</h1>
        <p class="subtitle">资产、风险与组合结构；金额单位 U，比率按小数契约展示</p>
      </div>
      <div v-if="enabled" class="date-tools">
        <button class="latest-btn" type="button" :disabled="!latestAvailable" @click="changeDate(latestAvailable)">
          最新数据
        </button>
        <DateStepper :model-value="selectedDate" @update:model-value="changeDate" />
      </div>
    </section>

    <section v-if="!enabled" class="whole-empty">
      <h2>zkfin 数据未启用</h2>
      <p>可在 datasource.config.json 中设置 features.zkfin=true。</p>
    </section>

    <template v-else-if="selectedDate">
      <div class="tab-bar" role="tablist" aria-label="zkfin 看板标签">
        <button role="tab" :aria-selected="activeTab === 'overview'" :class="{ active: activeTab === 'overview' }" @click="switchTab('overview')">
          资产总览
        </button>
        <button role="tab" :aria-selected="activeTab === 'analysis'" :class="{ active: activeTab === 'analysis' }" @click="switchTab('analysis')">
          分析 · 风险 · 组合
          <span v-if="bundle.risks.length" class="tab-badge">{{ bundle.risks.length }}</span>
        </button>
        <span v-if="loading" class="loading-hint">正在读取…</span>
      </div>

      <div v-if="baseError || dayError" class="request-error" role="alert">
        <span>{{ baseError || dayError }}；已有数据仍保留。</span>
        <button type="button" @click="refreshCurrent(false)">重试</button>
      </div>

      <div v-if="isEmpty" class="whole-empty">
        <h2>该日暂无 zkfin 数据</h2>
        <p v-if="latestAvailable && latestAvailable !== selectedDate">
          最近有数据日期：{{ compactToIso(latestAvailable) }}
          <button type="button" @click="changeDate(latestAvailable)">切到最新</button>
        </p>
      </div>

      <template v-else>
        <div v-show="activeTab === 'overview'" role="tabpanel">
          <AssetOverview
            :rows="rows"
            :current="currentRow"
            :summary="bundle.summary"
            :current-date="currentIso"
            :summary-error="bundle.errors?.summary"
          />
        </div>
        <div v-show="activeTab === 'analysis'" role="tabpanel">
          <AnalysisRiskPortfolio
            :analysis="bundle.analysis"
            :risks="bundle.risks"
            :portfolios="bundle.portfolios"
            :previous-portfolios="previousPortfolios"
            :debts="bundle.debts"
            :errors="bundle.errors"
            @retry="loadDay(false)"
          />
        </div>
      </template>
    </template>

    <section v-else-if="loaded" class="whole-empty">
      <h2>暂无 zkfin 数据</h2>
      <p>请确认 zkfin-data/catalog.csv 与 daily_summary.csv 是否已同步。</p>
    </section>
  </div>
</template>

<style scoped lang="scss">
.zkfin-page { max-width: 1520px; margin: 0 auto; padding: 28px 24px 52px; }
.page-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; margin-bottom: 20px; }
.eyebrow { color: #0f766e; font-size: 11px; font-weight: 700; letter-spacing: 1.6px; margin-bottom: 5px; }
h1 { font-size: 28px; letter-spacing: -0.4px; }
.subtitle { margin-top: 6px; color: #64748b; font-size: 13px; }
.date-tools { display: flex; align-items: center; gap: 10px; }
.latest-btn { height: 32px; padding: 0 13px; border: 1px solid #dbe3ef; border-radius: 7px; background: white; color: #475569; cursor: pointer; }
.latest-btn:hover:not(:disabled) { color: #2563eb; border-color: #93c5fd; }
.latest-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.tab-bar { display: flex; align-items: center; gap: 6px; margin-bottom: 18px; padding: 5px; width: fit-content; background: #eaf0f6; border-radius: 11px; }
.tab-bar button { border: 0; padding: 9px 18px; border-radius: 8px; background: transparent; color: #64748b; cursor: pointer; font-weight: 500; }
.tab-bar button.active { background: white; color: #1d4ed8; box-shadow: 0 2px 7px rgba(15, 23, 42, 0.08); font-weight: 600; }
.tab-badge { display: inline-grid; place-items: center; min-width: 20px; height: 20px; margin-left: 5px; padding: 0 5px; border-radius: 999px; background: #fee2e2; color: #b91c1c; font-size: 11px; }
.loading-hint { margin-left: 10px; color: #64748b; font-size: 12px; }
.request-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  padding: 12px 16px;
  border: 1px solid #fecaca;
  border-radius: 10px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 13px;

  button { border: 1px solid #fca5a5; background: white; color: #b91c1c; border-radius: 6px; padding: 4px 12px; cursor: pointer; }
}
.whole-empty { padding: 48px 24px; text-align: center; background: white; border: 1px dashed #cbd5e1; border-radius: 14px; color: #64748b; }
.whole-empty h2 { font-size: 18px; margin-bottom: 8px; }
.whole-empty button { border: 0; background: transparent; color: #2563eb; cursor: pointer; }
@media (max-width: 800px) {
  .page-heading { flex-direction: column; align-items: flex-start; }
}
</style>
