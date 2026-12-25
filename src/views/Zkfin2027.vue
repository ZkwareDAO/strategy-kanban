<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { EChartsOption } from 'echarts'
import EChartPanel from '@/components/charts/EChartPanel.vue'
import DonutShareChart from '@/components/charts/DonutShareChart.vue'
import { zkfin2027Repository } from '@/data/repository/zkfin2027Repository'
import type { Zkfin2027Report, Zkfin2027Token } from '@/models/zkfin2027'
import { mapWithConcurrency } from '@/utils/concurrency'
import { formatPct, formatSignedAmount, trendClass } from '@/utils/numberFormat'
import {
  accountDisplayName,
  buildAccountChartSlices,
  buildAccountViews,
  buildLiabilityBreakdown,
  buildTokenChartSlices,
  buildTokenAccountDistribution,
  buildTokenHistoryDetail,
  buildTokenShareRows,
  buildTokenYesterdayChanges,
  escapeHtml,
  formatDecimalText,
  formatMoneyNumber,
  formatMoneyText,
  formatQuantitySigned,
  formatQuantityValue,
  formatSharePercent,
  liabilityKindLabel,
  parseNumericText,
  selectHistoryDates,
  splitRowsByMinValue,
  tokenDisplayName,
} from '@/utils/zkfin2027View'

type LoadStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error'
type SortDirection = 'desc' | 'asc'

const indexStatus = ref<LoadStatus>('loading')
const indexError = ref('')
const dates = ref<string[]>([])
const selectedDate = ref('')

const reportStatus = ref<LoadStatus>('idle')
const reportError = ref('')
const refreshing = ref(false)
const report = ref<Zkfin2027Report | null>(null)
const sortDirection = ref<SortDirection>('desc')
const showFullSha = ref(false)
const showAccountCards = ref(false)
const expandedToken = ref<string | null>(null)
const tokenModalRef = ref<HTMLElement | null>(null)
const tokenDetailsRef = ref<HTMLDetailsElement | null>(null)
const liabilityDetailsRef = ref<HTMLDetailsElement | null>(null)
let lastFocusedRow: HTMLElement | null = null
const historyStatus = ref<'idle' | 'loading' | 'ready'>('idle')
const historyReports = ref<Record<string, Zkfin2027Report>>({})
const historyValidDates = ref<string[]>([])

let indexSequence = 0
let reportSequence = 0
let historySequence = 0
let refreshTimer: ReturnType<typeof setInterval> | null = null

const dateOptions = computed(() => [...dates.value].sort((a, b) => b.localeCompare(a)))
const tokens = computed(() => report.value?.totals.tokens ?? [])
const unpriced = computed(() => report.value?.totals.unpriced ?? [])
const liabilities = computed(
  () => report.value?.liabilities ?? { items: [], totalU: null, pending: false },
)
const selfService = computed(() => report.value?.selfServiceBalance ?? null)
const pmMainBalance = computed(() => report.value?.pmMainBalance ?? null)

const tokenView = computed(() => buildTokenShareRows(tokens.value, report.value?.totals.totalAssetsU ?? null))
const previousDayDate = computed<string | null>(() => {
  if (!report.value || !selectedDate.value || historyStatus.value !== 'ready') return null
  const currentDate = report.value.header.date ?? selectedDate.value
  return historyValidDates.value
    .filter((date) => date < currentDate)
    .sort()
    .at(-1) ?? null
})
const tokenYesterdayChanges = computed(() => {
  const previousDate = previousDayDate.value
  const previousTokens: Zkfin2027Token[] | null = previousDate
    ? historyReports.value[previousDate]?.totals.tokens ?? null
    : null
  return buildTokenYesterdayChanges(tokenView.value.rows, previousTokens)
})
function yesterdayDelta(token: string): number | null {
  return tokenYesterdayChanges.value.get(token)?.delta ?? null
}
const sortedTokenRows = computed(() => {
  const factor = sortDirection.value === 'desc' ? -1 : 1
  const changed = (token: string) => {
    const delta = yesterdayDelta(token)
    return delta !== null && delta !== 0
  }
  return [...tokenView.value.rows].sort((a, b) => {
    const aChanged = changed(a.token)
    const bChanged = changed(b.token)
    // 昨日有变动的代币优先展示
    if (aChanged !== bChanged) return aChanged ? -1 : 1
    if (a.value === null && b.value === null) return 0
    // 缺失值始终排最后，避免被当成 0 值
    if (a.value === null) return 1
    if (b.value === null) return -1
    return (a.value - b.value) * factor
  })
})
const tokenChartSlices = computed(() => buildTokenChartSlices(tokenView.value.rows, tokenView.value.total))
const tokenTotalShare = computed(() => (
  parseNumericText(report.value?.totals.totalAssetsU ?? null) !== null ? '100.00%' : '—'
))
const tokenFilter = computed(() => splitRowsByMinValue(sortedTokenRows.value))
const visibleTokenRows = computed(() => tokenFilter.value.visible)
const hiddenTokenCount = computed(() => tokenFilter.value.hiddenCount)
const accountViews = computed(() => buildAccountViews(
  report.value?.accounts ?? [],
  report.value?.totals.totalAssetsU ?? null,
))
const hasAccounts = computed(() => accountViews.value.length > 0)
const expandedTokenRow = computed(() => (
  tokenView.value.rows.find((row) => row.token === expandedToken.value) ?? null
))
const tokenDetail = computed(() => {
  if (!expandedToken.value || !report.value || historyStatus.value !== 'ready') return null
  return buildTokenHistoryDetail({
    token: expandedToken.value,
    currentReport: report.value,
    reportsByDate: historyReports.value,
    validDates: historyValidDates.value,
  })
})
const tokenHistorySeries = computed(() => {
  if (!expandedToken.value) return []
  return [...historyValidDates.value].sort().map((date) => {
    const historyReport = historyReports.value[date]
    const token = historyReport?.totals.tokens.find((item) => item.token === expandedToken.value) ?? null
    return {
      date,
      quantity: parseNumericText(token?.quantity ?? null),
      valueU: parseNumericText(token?.valueU ?? null),
    }
  })
})
const tokenHistoryChartAvailable = computed(() => (
  tokenHistorySeries.value.filter((point) => point.quantity !== null).length >= 2
))
const tokenAccountDistribution = computed(() => {
  if (!expandedToken.value || !report.value) {
    return { holdings: [], slices: [], holderCount: 0, total: null }
  }
  return buildTokenAccountDistribution(report.value.accounts ?? [], expandedToken.value)
})
const tokenHistoryOption = computed<EChartsOption>(() => ({
  grid: { left: 8, right: 12, top: 14, bottom: 24 },
  xAxis: {
    type: 'category',
    boundaryGap: false,
    data: tokenHistorySeries.value.map((point) => point.date.slice(5)),
    axisLine: { lineStyle: { color: '#e2e8f0' } },
    axisTick: { show: false },
    axisLabel: { color: '#64748b', fontSize: 11 },
  },
  yAxis: { type: 'value', show: false, scale: true },
  tooltip: {
    trigger: 'axis',
    confine: true,
    backgroundColor: 'rgba(15, 34, 61, 0.94)',
    borderWidth: 0,
    textStyle: { color: '#f8fafc', fontSize: 12 },
    formatter: (params: unknown) => {
      const list = Array.isArray(params) ? params : [params]
      const index = typeof list[0] === 'object' && list[0] !== null
        ? (list[0] as { dataIndex?: number }).dataIndex
        : undefined
      const point = typeof index === 'number' ? tokenHistorySeries.value[index] : undefined
      if (!point) return ''
      return `${escapeHtml(point.date)}<br/>数量：${formatQuantityValue(point.quantity)}<br/>价值 U：${formatMoneyNumber(point.valueU)}`
    },
  },
  series: [{
    type: 'line',
    data: tokenHistorySeries.value.map((point) => point.quantity),
    showSymbol: true,
    symbolSize: 8,
    connectNulls: false,
    smooth: false,
    lineStyle: { width: 2, color: '#257de0' },
    itemStyle: { color: '#257de0', borderColor: '#ffffff', borderWidth: 2 },
    areaStyle: { color: 'rgba(37, 125, 224, 0.08)' },
  }],
}))
const accountChartSlices = computed(() => buildAccountChartSlices(accountViews.value))
const accountOtherDetails = computed(() => {
  const topKeys = new Set(
    accountViews.value
      .filter((account) => (account.total ?? 0) > 0)
      .slice(0, 8)
      .map((account) => account.key),
  )
  return accountViews.value
    .filter((account) => (account.total ?? 0) > 0 && !topKeys.has(account.key))
    .map((account) => ({
      key: account.key,
      label: accountDisplayName(account),
      valueText: formatMoneyText(account.totalU),
      shareText: formatSharePercent(account.share),
    }))
})

const liabilityTotalRaw = computed(
  () => liabilities.value.totalU ?? report.value?.totals.totalLiabilitiesU ?? null,
)
const liabilityBreakdown = computed(() => buildLiabilityBreakdown(
  liabilities.value,
  report.value?.totals.totalLiabilitiesU ?? null,
))

const configRows = computed(() => {
  const header = report.value?.header
  if (!header) return []
  const keys = [...new Set([
    ...Object.keys(header.configEffectiveDates),
    ...Object.keys(header.configSha256),
  ])]
  return keys.map((key) => {
    const fullSha = header.configSha256[key] ?? null
    return {
      key,
      effectiveDate: header.configEffectiveDates[key] ?? null,
      fullSha,
      shortSha: fullSha ? shortShaText(fullSha) : null,
    }
  })
})

const sortAria = computed<'ascending' | 'descending'>(() => (
  sortDirection.value === 'desc' ? 'descending' : 'ascending'
))
const sortIndicator = computed(() => (sortDirection.value === 'desc' ? '↓' : '↑'))
const sortTitle = computed(() => (sortDirection.value === 'desc' ? '按价值升序' : '按价值降序'))

function show(raw: string | null | undefined): string {
  return raw === null || raw === undefined || raw === '' ? '—' : raw
}

function yesterdayChangeText(token: string): string {
  return historyStatus.value === 'ready' ? formatQuantitySigned(yesterdayDelta(token)) : '…'
}

function yesterdayChangeTitle(): string {
  if (historyStatus.value !== 'ready') return '正在读取历史数据'
  return previousDayDate.value ? `相对 ${previousDayDate.value}` : '暂无历史对比'
}

function shortShaText(sha: string): string {
  return sha.length > 12 ? sha.slice(0, 12) : sha
}

function collapseDetails(target: HTMLDetailsElement | null) {
  if (target) target.open = false
}

function barWidth(share: number | null): string {
  if (share === null || !Number.isFinite(share)) return '0%'
  return `${Math.max(0, Math.min(100, share * 100)).toFixed(2)}%`
}

function formatPctOrDash(value: number | null): string {
  return value === null ? '—' : formatPct(value, true)
}

async function ensureHistoryLoaded() {
  if (historyStatus.value !== 'idle' || !report.value || !selectedDate.value) return
  const currentReport = report.value
  const currentDate = currentReport.header.date ?? selectedDate.value
  const windowDates = selectHistoryDates(dates.value, currentDate)
  if (windowDates.length === 0 || windowDates.at(-1) !== currentDate) windowDates.push(currentDate)
  const sequence = ++historySequence
  const selected = selectedDate.value
  historyStatus.value = 'loading'
  const baseMap: Record<string, Zkfin2027Report> = { [currentDate]: currentReport }
  const extraDates = windowDates.filter((date) => date !== currentDate)
  const fetched = await mapWithConcurrency(extraDates, 6, async (date) => {
    try {
      const result = await zkfin2027Repository.getReport(date)
      return { date, report: result.status === 'ok' ? result.value : null }
    } catch {
      return { date, report: null }
    }
  })
  if (sequence !== historySequence || selectedDate.value !== selected) return
  const merged: Record<string, Zkfin2027Report> = { ...baseMap }
  for (const item of fetched) {
    if (item.report) merged[item.date] = item.report
  }
  historyReports.value = merged
  historyValidDates.value = windowDates.filter((date) => Boolean(merged[date]))
  historyStatus.value = 'ready'
}

function toggleToken(token: string, event?: Event) {
  if (expandedToken.value === token) {
    closeTokenModal()
    return
  }
  const target = event?.currentTarget
  lastFocusedRow = target instanceof HTMLElement ? target : null
  expandedToken.value = token
  void ensureHistoryLoaded()
}

function closeTokenModal() {
  if (expandedToken.value === null) return
  expandedToken.value = null
  void nextTick(() => {
    lastFocusedRow?.focus()
    lastFocusedRow = null
  })
}

watch(expandedToken, async (token) => {
  if (typeof document === 'undefined') return
  document.body.style.overflow = token ? 'hidden' : ''
  if (token) {
    await nextTick()
    tokenModalRef.value?.focus()
  }
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.body.style.overflow = ''
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
  if (refreshTimer !== null) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
})

async function loadIndex(preferredDate?: string) {
  const sequence = ++indexSequence
  indexStatus.value = 'loading'
  indexError.value = ''
  let result
  try {
    result = await zkfin2027Repository.getIndex()
  } catch {
    result = null
  }
  if (sequence !== indexSequence) return
  if (!result || result.status === 'error') {
    indexStatus.value = 'error'
    indexError.value = '日期索引读取失败，请稍后重试'
    return
  }
  if (result.status === 'missing' || !result.value || result.value.dates.length === 0) {
    dates.value = []
    selectedDate.value = ''
    report.value = null
    reportStatus.value = 'idle'
    indexStatus.value = 'missing'
    return
  }
  dates.value = result.value.dates
  indexStatus.value = 'ready'
  const fallbackDate = [...dates.value].sort().at(-1)!
  const nextDate = preferredDate && dates.value.includes(preferredDate)
    ? preferredDate
    : result.value.latest || fallbackDate
  await loadReport(nextDate)
}

async function loadReport(date: string) {
  if (!date) return
  selectedDate.value = date
  sortDirection.value = 'desc'
  showFullSha.value = false
  showAccountCards.value = false
  expandedToken.value = null
  historyStatus.value = 'idle'
  historyReports.value = {}
  historyValidDates.value = []
  historySequence += 1
  const sequence = ++reportSequence
  reportStatus.value = 'loading'
  reportError.value = ''
  report.value = null
  let result
  try {
    result = await zkfin2027Repository.getReport(date)
  } catch {
    result = null
  }
  if (sequence !== reportSequence || selectedDate.value !== date) return
  if (!result || result.status === 'error') {
    reportStatus.value = 'error'
    reportError.value = `${date} 报告读取失败，请稍后重试`
    return
  }
  if (result.status === 'missing' || !result.value) {
    reportStatus.value = 'missing'
    return
  }
  report.value = result.value
  reportStatus.value = 'ready'
  void ensureHistoryLoaded()
}

function onDateChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (!value || value === selectedDate.value || !dates.value.includes(value)) return
  void loadReport(value)
}

function retryIndex() {
  void loadIndex()
}

function retryReport() {
  if (selectedDate.value) void loadReport(selectedDate.value)
}

async function refreshData(manual = false) {
  if (refreshing.value) return
  if (!manual && (indexStatus.value === 'loading' || reportStatus.value === 'loading')) return
  refreshing.value = true
  try {
    zkfin2027Repository.clearCache()
    const currentDate = selectedDate.value
    const indexResult = await zkfin2027Repository.getIndex().catch(() => null)
    if (!indexResult || indexResult.status !== 'ok' || !indexResult.value || indexResult.value.dates.length === 0) {
      if (manual) await loadIndex(currentDate || undefined)
      return
    }
    dates.value = indexResult.value.dates
    indexStatus.value = 'ready'
    const targetDate = currentDate && dates.value.includes(currentDate)
      ? currentDate
      : (indexResult.value.latest || [...dates.value].sort().at(-1)!)
    const reportResult = await zkfin2027Repository.getReport(targetDate).catch(() => null)
    if (!reportResult || reportResult.status !== 'ok' || !reportResult.value) {
      if (manual) await loadReport(targetDate)
      return
    }
    if (targetDate !== selectedDate.value) {
      await loadReport(targetDate)
      return
    }
    const nextReport = reportResult.value
    reportStatus.value = 'ready'
    reportError.value = ''
    const changed = !report.value || JSON.stringify(report.value) !== JSON.stringify(nextReport)
    if (changed) {
      report.value = nextReport
      historyStatus.value = 'idle'
      historyReports.value = {}
      historyValidDates.value = []
      historySequence += 1
      void ensureHistoryLoaded()
    }
  } finally {
    refreshing.value = false
  }
}

function handleVisibilityChange() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    void refreshData(false)
  }
}

function toggleValueSort() {
  sortDirection.value = sortDirection.value === 'desc' ? 'asc' : 'desc'
}

onMounted(() => {
  void loadIndex()
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }
  refreshTimer = setInterval(() => {
    void refreshData(false)
  }, 30000)
})
</script>

<template>
  <div class="zkfin2027-page">
    <header class="top-toolbar">
      <div class="toolbar-title">
        <h1>zkfin2027</h1>
        <span class="toolbar-tag">只读报告</span>
      </div>
      <div class="toolbar-right">
        <div v-if="reportStatus === 'ready' && report" class="date-chip" aria-label="数据日期与时点">
          <span class="date-chip-label">数据日期</span>
          <strong>{{ show(report.header.date ?? selectedDate) }}</strong>
          <span class="date-chip-divider" aria-hidden="true"></span>
          <span class="date-chip-label">数据时点</span>
          <strong>{{ show(report.header.dataTimepoint) }}</strong>
        </div>
        <div class="date-tools">
          <label class="date-label" for="zkfin2027-date">日期</label>
          <select
            id="zkfin2027-date"
            class="date-select"
            :value="selectedDate"
            :disabled="indexStatus !== 'ready'"
            @change="onDateChange"
          >
            <option v-for="date in dateOptions" :key="date" :value="date">{{ date }}</option>
          </select>
          <span v-if="reportStatus === 'loading'" class="loading-hint">读取中…</span>
          <button
            type="button"
            class="refresh-data-btn"
            :disabled="refreshing || reportStatus === 'loading' || indexStatus !== 'ready'"
            title="重新读取最新数据（页面每 30 秒自动检查更新）"
            @click="refreshData(true)"
          >
            {{ refreshing ? '刷新中…' : '刷新' }}
          </button>
        </div>
      </div>
    </header>

    <section v-if="indexStatus === 'loading'" class="state-card" aria-busy="true">
      正在读取日期索引…
    </section>
    <section v-else-if="indexStatus === 'error'" class="state-card error-card" role="alert">
      <h2>zkfin2027 数据暂不可用</h2>
      <p>{{ indexError }}</p>
      <button type="button" class="action-btn" @click="retryIndex">重试</button>
    </section>
    <section v-else-if="indexStatus === 'missing'" class="state-card">
      <h2>暂无 zkfin2027 数据</h2>
      <p>
        未找到可用的日期索引（index.json）。本地开发请将 reports 目录映射到
        public/zkfin2027-data，并生成 index.json。
      </p>
      <button type="button" class="action-btn" @click="retryIndex">重新检查</button>
    </section>

    <template v-else>
      <section v-if="reportStatus === 'loading'" class="state-card" aria-busy="true">
        正在读取 {{ selectedDate }} 报告…
      </section>
      <section v-else-if="reportStatus === 'error'" class="state-card error-card" role="alert">
        <h2>报告读取失败</h2>
        <p>{{ reportError }}</p>
        <button type="button" class="action-btn" @click="retryReport">重试</button>
      </section>
      <section v-else-if="reportStatus === 'missing'" class="state-card">
        <h2>该日暂无报告</h2>
        <p>未找到 {{ selectedDate }}/report.json，请切换日期或确认数据已同步。</p>
      </section>

      <template v-else-if="reportStatus === 'ready' && report">
        <section class="hero" aria-label="资产总览">
          <div class="hero-main">
            <span class="hero-label">总资产 (U)</span>
            <strong class="hero-value" data-metric="total-assets">
              {{ formatMoneyText(report.totals.totalAssetsU) }}
            </strong>
          </div>
          <div class="hero-side">
            <div class="hero-stat">
              <span>总负债 (U)</span>
              <strong data-metric="total-liabilities">{{ formatMoneyText(report.totals.totalLiabilitiesU) }}</strong>
            </div>
            <div class="hero-stat">
              <span>净资产 (U)</span>
              <strong data-metric="net-assets">{{ formatMoneyText(report.totals.netAssetsU) }}</strong>
            </div>
            <p v-if="report.totals.liabilitiesPending" class="hero-warning" role="status">
              liabilities_pending = true：负债明细存在待处理项，总负债与净资产仅供参考。
            </p>
          </div>
        </section>

        <section class="panel composition-panel" aria-label="分代币构成">
          <header class="panel-head">
            <div>
              <h2>分代币构成</h2>
              <p class="panel-sub">共 {{ tokens.length }} 个代币，按价值降序；明细默认隐藏价值 &lt;10U 的小额代币。</p>
            </div>
          </header>

          <DonutShareChart
            :slices="tokenChartSlices"
            center-label="总资产 (U)"
            :center-value="formatMoneyText(report.totals.totalAssetsU)"
            legend-title="价值分布"
            legend-note="Top 8 与「其他」"
            value-label="价值 U"
            empty-text="暂无可视化数据"
            hide-center
          />

          <details ref="tokenDetailsRef" class="token-details">
            <summary>
              <span>分代币明细（{{ tokens.length }} 项）</span>
              <span class="summary-hint">点击展开 / 收起代币明细表</span>
            </summary>
            <div class="table-wrap details-table-wrap">
              <table class="data-table token-table">
                <thead>
                  <tr>
                    <th scope="col">代币</th>
                    <th scope="col" class="num">数量</th>
                    <th scope="col" class="num">昨日余额变化</th>
                    <th scope="col" class="num">价格 (U)</th>
                    <th scope="col" class="num" :aria-sort="sortAria">
                      <button type="button" class="sort-btn" :title="sortTitle" @click="toggleValueSort">
                        价值 (U) <span class="sort-ind" aria-hidden="true">{{ sortIndicator }}</span>
                      </button>
                    </th>
                    <th scope="col" class="num">占比</th>
                    <th scope="col" class="action-col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="sortedTokenRows.length === 0">
                    <td colspan="7" class="empty-cell">暂无代币明细</td>
                  </tr>
                  <tr v-else-if="visibleTokenRows.length === 0">
                    <td colspan="7" class="empty-cell">暂无可展示代币（价值均 &lt;10U）</td>
                  </tr>
                  <tr
                    v-for="(row, index) in visibleTokenRows"
                    :key="`${row.token}-${index}`"
                    class="token-row"
                    :class="{ 'is-expanded': expandedToken === row.token }"
                    tabindex="0"
                    role="button"
                    :aria-expanded="expandedToken === row.token ? 'true' : 'false'"
                    :aria-label="`${tokenDisplayName(row.token)} 余额变化明细`"
                    @click="toggleToken(row.token, $event)"
                    @keydown.enter.prevent="toggleToken(row.token, $event)"
                    @keydown.space.prevent="toggleToken(row.token, $event)"
                  >
                    <td class="token-cell">{{ tokenDisplayName(row.token) }}</td>
                    <td class="num">{{ formatDecimalText(row.quantity) }}</td>
                    <td class="num change-cell" :title="yesterdayChangeTitle()">
                      <span class="change-num" :class="trendClass(yesterdayDelta(row.token))">
                        {{ yesterdayChangeText(row.token) }}
                      </span>
                    </td>
                    <td class="num">{{ formatDecimalText(row.priceU) }}</td>
                    <td class="num value-cell">{{ formatMoneyText(row.valueU) }}</td>
                    <td class="num share-cell">
                      <span class="share-bar" aria-hidden="true">
                        <span class="share-bar-fill" :style="{ width: barWidth(row.share) }"></span>
                      </span>
                      <span>{{ formatSharePercent(row.share) }}</span>
                    </td>
                    <td class="action-cell"><span class="row-detail-hint" aria-hidden="true">查看明细</span></td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr class="total-row">
                    <th scope="row">合计</th>
                    <td class="num">—</td>
                    <td class="num">—</td>
                    <td class="num">—</td>
                    <td class="num value-cell" data-metric="token-total">
                      {{ formatMoneyText(report.totals.totalAssetsU) }}
                    </td>
                    <td class="num">{{ tokenTotalShare }}</td>
                    <td class="action-cell"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p v-if="hiddenTokenCount > 0" class="hidden-hint">
              已隐藏 {{ hiddenTokenCount }} 项（价值 &lt;10U）
            </p>
            <div class="details-foot">
              <button
                type="button"
                class="details-collapse-btn"
                @click="collapseDetails(tokenDetailsRef)"
              >
                收起代币明细表 ↑
              </button>
            </div>
          </details>
        </section>

        <section class="panel accounts-panel" aria-label="分账号代币组成">
          <header class="panel-head">
            <div>
              <h2>分账号代币组成</h2>
              <p class="panel-sub">
                <template v-if="hasAccounts">
                  共 {{ accountViews.length }} 个账号，按小计降序；账号卡默认收起，点击「账号明细」展开。
                </template>
                <template v-else>按账号展示各账号代币组成。</template>
              </p>
            </div>
          </header>
          <div v-if="!hasAccounts" class="accounts-empty">数据源未提供分账号数据</div>
          <template v-else>
            <DonutShareChart
              class="accounts-composition"
              :slices="accountChartSlices"
              :other-details="accountOtherDetails"
              center-label="账号合计 (U)"
              :center-value="formatMoneyText(report.totals.totalAssetsU)"
              legend-title="账号余额占比"
              legend-note="Top 8 与「其他」"
              value-label="小计 U"
              empty-text="暂无可视化数据"
            />
            <div class="accounts-cards-section">
              <button
                type="button"
                class="accounts-toggle"
                :aria-expanded="showAccountCards ? 'true' : 'false'"
                aria-controls="accounts-grid"
                @click="showAccountCards = !showAccountCards"
              >
                <span>账号明细（{{ accountViews.length }} 个）</span>
                <span class="summary-hint">{{ showAccountCards ? '点击收起账号卡' : '点击展开账号卡' }}</span>
              </button>
              <div v-if="showAccountCards" id="accounts-grid" class="accounts-grid">
              <article v-for="account in accountViews" :key="account.key" class="account-card">
                <div class="account-head">
                  <div class="account-ident">
                    <div class="account-tags">
                      <span v-if="account.source" class="account-tag">{{ account.source }}</span>
                      <span v-if="account.venue" class="account-tag">{{ account.venue }}</span>
                      <span v-if="account.account" class="account-name">{{ account.account }}</span>
                    </div>
                    <span v-if="account.address" class="account-address mono" :title="account.address">
                      {{ account.address }}
                    </span>
                  </div>
                  <div class="account-total">
                    <span>小计 U · 占比 {{ formatSharePercent(account.share) }}</span>
                    <strong>{{ formatMoneyText(account.totalU) }}</strong>
                  </div>
                </div>
                <details class="account-details">
                  <summary>
                    <span>代币明细（{{ account.tokenRows.length }} 项）</span>
                    <span class="summary-hint">点击展开 / 收起代币占比图</span>
                  </summary>
                  <div class="account-composition">
                    <DonutShareChart
                      :slices="account.tokenChartSlices"
                      center-label="账号小计 (U)"
                      :center-value="formatMoneyText(account.totalU)"
                      legend-title="代币占比"
                      legend-note="Top 8 与「其他」"
                      value-label="价值 U"
                      empty-text="暂无代币明细"
                      height="200px"
                      compact
                      hide-center
                    />
                    <p v-if="account.tokenChartHiddenCount > 0" class="hidden-hint">
                      已隐藏 {{ account.tokenChartHiddenCount }} 项 &lt;10U
                    </p>
                  </div>
                </details>
              </article>
              </div>
            </div>
          </template>
        </section>

        <section class="panel liabilities-panel" aria-label="负债">
          <header class="panel-head">
            <div>
              <h2>负债</h2>
              <p class="panel-sub">先看负债总额与结构，再按需展开明细。</p>
            </div>
          </header>

          <div class="liability-summary">
            <div class="liability-total">
              <span class="liability-total-label">总负债 (U)</span>
              <strong data-metric="liabilities-total">{{ formatMoneyText(liabilityTotalRaw) }}</strong>
            </div>
            <div class="liability-breakdown">
              <div class="breakdown-item">
                <div class="breakdown-head">
                  <span class="breakdown-label">配置 / 债务负债 <em>{{ liabilityBreakdown.otherCount }} 项</em></span>
                  <strong>{{ formatMoneyNumber(liabilityBreakdown.otherTotal) }}</strong>
                </div>
                <div class="breakdown-track" aria-hidden="true">
                  <span class="breakdown-fill other" :style="{ width: barWidth(liabilityBreakdown.otherShare) }"></span>
                </div>
                <span class="breakdown-share">{{ formatSharePercent(liabilityBreakdown.otherShare) }}</span>
              </div>
              <div class="breakdown-item negative">
                <div class="breakdown-head">
                  <span class="breakdown-label">负余额负债 <em>{{ liabilityBreakdown.negativeCount }} 项</em></span>
                  <strong>{{ formatMoneyNumber(liabilityBreakdown.negativeTotal) }}</strong>
                </div>
                <div class="breakdown-track" aria-hidden="true">
                  <span class="breakdown-fill negative" :style="{ width: barWidth(liabilityBreakdown.negativeShare) }"></span>
                </div>
                <span class="breakdown-share">{{ formatSharePercent(liabilityBreakdown.negativeShare) }}</span>
              </div>
            </div>
          </div>

          <p v-if="liabilities.pending" class="inline-warning" role="status">
            liabilities.pending = true：负债明细尚未完整。
          </p>

          <details ref="liabilityDetailsRef" class="liability-details">
            <summary>
              <span>负债明细（{{ liabilities.items.length }} 项）</span>
              <span class="summary-hint">点击展开 / 收起负债明细</span>
            </summary>
            <div class="table-wrap details-table-wrap">
              <table class="data-table liabilities-table">
                <thead>
                  <tr>
                    <th scope="col">名称</th>
                    <th scope="col">类型</th>
                    <th scope="col">币种</th>
                    <th scope="col" class="num">数量</th>
                    <th scope="col" class="num">价格 (U)</th>
                    <th scope="col" class="num">价值 (U)</th>
                    <th scope="col">备注</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="liabilities.items.length === 0">
                    <td colspan="7" class="empty-cell">暂无负债明细</td>
                  </tr>
                  <tr v-for="(item, index) in liabilities.items" :key="`${item.name ?? 'item'}-${index}`">
                    <td>{{ show(item.name) }}</td>
                    <td>
                      <span :class="{ 'kind-negative': item.kind === 'negative_balance' }">
                        {{ liabilityKindLabel(item.kind) }}
                      </span>
                    </td>
                    <td>{{ show(item.currency) }}</td>
                    <td class="num">{{ show(item.amount) }}</td>
                    <td class="num">{{ show(item.priceU) }}</td>
                    <td class="num value-cell">{{ formatMoneyText(item.valueU) }}</td>
                    <td class="note-cell">{{ show(item.note) }}</td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr class="total-row">
                    <th colspan="5" scope="row" class="total-label">合计 (U)</th>
                    <td class="num value-cell" data-metric="liabilities-table-total">
                      {{ formatMoneyText(liabilityTotalRaw) }}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div class="details-foot">
              <button
                type="button"
                class="details-collapse-btn"
                @click="collapseDetails(liabilityDetailsRef)"
              >
                收起负债明细 ↑
              </button>
            </div>
          </details>
        </section>

        <div class="utility-grid" :class="{ 'utility-grid--single': unpriced.length === 0 }">
          <section v-if="unpriced.length > 0" class="panel unpriced-panel" aria-label="未定价代币">
            <header class="panel-head">
              <div>
                <h2>未定价代币 <span class="tag-neutral">不计入总资产</span></h2>
                <p class="panel-sub">{{ unpriced.length }} 项缺少价格，未计入估值。</p>
              </div>
            </header>
            <ul class="unpriced-list">
              <li v-for="(row, index) in unpriced" :key="`${row.token}-${index}`">
                <span class="unpriced-token">{{ show(row.token) }}</span>
                <span class="unpriced-qty">数量 {{ show(row.quantity) }}</span>
              </li>
            </ul>
          </section>

          <section class="panel self-service-panel" aria-label="自服务余额">
            <header class="panel-head">
              <div>
                <h2>自服务余额 <span class="tag-neutral">不计入总资产</span></h2>
                <p v-if="selfService" class="panel-sub">
                  {{ show(selfService.exchange) }} · {{ show(selfService.account) }} ·
                  {{ show(selfService.instrumentType) }}
                </p>
              </div>
            </header>
            <template v-if="!selfService">
              <p class="empty-cell">暂无自服务余额数据</p>
            </template>
            <template v-else>
              <dl class="meta-grid compact">
                <div class="meta-item">
                  <dt>exchange</dt>
                  <dd>{{ show(selfService.exchange) }}</dd>
                </div>
                <div class="meta-item">
                  <dt>account</dt>
                  <dd>{{ show(selfService.account) }}</dd>
                </div>
                <div class="meta-item">
                  <dt>ok</dt>
                  <dd>{{ selfService.ok === null ? '—' : String(selfService.ok) }}</dd>
                </div>
                <div class="meta-item">
                  <dt>collected_at</dt>
                  <dd>{{ show(selfService.collectedAt) }}</dd>
                </div>
              </dl>
              <div v-if="selfService.ok === false" class="alert-danger" role="status">
                <strong>余额读取降级：</strong>{{ show(selfService.message) }}
                <span v-if="selfService.errorKind || selfService.httpStatus" class="degrade-detail">
                  （{{ show(selfService.errorKind || selfService.httpStatus) }}）
                </span>
              </div>
              <div v-else-if="selfService.ok === null" class="alert-warn" role="status">
                余额状态未知：{{ show(selfService.message) }}
              </div>
              <div class="table-wrap">
                <table class="data-table compact-table">
                  <thead>
                    <tr>
                      <th scope="col">币种</th>
                      <th scope="col" class="num">equity</th>
                      <th scope="col" class="num">available</th>
                      <th scope="col" class="num">margin_used</th>
                      <th scope="col" class="num">unrealized_pnl</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-if="selfService.balances.length === 0">
                      <td colspan="5" class="empty-cell">暂无余额明细</td>
                    </tr>
                    <tr v-for="(row, index) in selfService.balances" :key="`${row.currency}-${index}`">
                      <td>{{ show(row.currency) }}</td>
                      <td class="num value-cell">{{ show(row.equity) }}</td>
                      <td class="num">{{ show(row.available) }}</td>
                      <td class="num">{{ show(row.marginUsed) }}</td>
                      <td class="num">{{ show(row.unrealizedPnl) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </section>
        </div>

        <section class="panel pm-main-panel" aria-label="Polymarket 余额">
          <header class="panel-head">
            <div>
              <h2>Polymarket 余额 <span class="tag-neutral">不计入总资产 / 负债</span></h2>
              <p v-if="pmMainBalance" class="panel-sub">
                {{ show(pmMainBalance.exchange) }} · {{ show(pmMainBalance.account) }} ·
                {{ show(pmMainBalance.instrumentType) }}
              </p>
            </div>
          </header>
          <template v-if="!pmMainBalance">
            <p class="empty-cell">暂无 pm_main 数据</p>
          </template>
          <template v-else>
            <dl class="meta-grid compact">
              <div class="meta-item">
                <dt>exchange</dt>
                <dd>{{ show(pmMainBalance.exchange) }}</dd>
              </div>
              <div class="meta-item">
                <dt>account</dt>
                <dd>{{ show(pmMainBalance.account) }}</dd>
              </div>
              <div class="meta-item">
                <dt>ok</dt>
                <dd>{{ pmMainBalance.ok === null ? '—' : String(pmMainBalance.ok) }}</dd>
              </div>
              <div class="meta-item">
                <dt>collected_at</dt>
                <dd>{{ show(pmMainBalance.collectedAt) }}</dd>
              </div>
            </dl>
            <div v-if="pmMainBalance.ok === false" class="alert-danger" role="status">
              <strong>余额读取降级：</strong>{{ show(pmMainBalance.message) }}
              <span v-if="pmMainBalance.reason" class="degrade-detail">（{{ show(pmMainBalance.reason) }}）</span>
              <span v-else-if="pmMainBalance.errorKind || pmMainBalance.httpStatus" class="degrade-detail">
                （{{ show(pmMainBalance.errorKind || pmMainBalance.httpStatus) }}）
              </span>
            </div>
            <div v-else-if="pmMainBalance.ok === null" class="alert-warn" role="status">
              余额状态未知：{{ show(pmMainBalance.message) }}
            </div>
            <div class="table-wrap">
              <table class="data-table compact-table">
                <thead>
                  <tr>
                    <th scope="col">币种</th>
                    <th scope="col" class="num">equity</th>
                    <th scope="col" class="num">available</th>
                    <th scope="col" class="num">margin_used</th>
                    <th scope="col" class="num">unrealized_pnl</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="pmMainBalance.balances.length === 0">
                    <td colspan="5" class="empty-cell">暂无余额明细</td>
                  </tr>
                  <tr v-for="(row, index) in pmMainBalance.balances" :key="`${row.currency}-${index}`">
                    <td>{{ show(row.currency) }}</td>
                    <td class="num value-cell">{{ show(row.equity) }}</td>
                    <td class="num">{{ show(row.available) }}</td>
                    <td class="num">{{ show(row.marginUsed) }}</td>
                    <td class="num">{{ show(row.unrealizedPnl) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </section>

        <details class="report-details">
          <summary>
            <span class="report-summary-title">报告信息与配置</span>
            <span class="report-summary-hint">数据时点 / run_id / 规则版本 / 生成时间 / 配置 sha / manifest</span>
          </summary>
          <div class="report-body">
            <dl class="meta-grid">
              <div class="meta-item">
                <dt>data_timepoint</dt>
                <dd>{{ show(report.header.dataTimepoint) }}</dd>
              </div>
              <div class="meta-item">
                <dt>run_id</dt>
                <dd class="mono">{{ show(report.header.runId) }}</dd>
              </div>
              <div class="meta-item">
                <dt>rule_version</dt>
                <dd>{{ show(report.header.ruleVersion) }}</dd>
              </div>
              <div class="meta-item">
                <dt>generated_at</dt>
                <dd>{{ show(report.header.generatedAt) }}</dd>
              </div>
              <div class="meta-item wide">
                <dt>raw_manifest_summary</dt>
                <dd class="mono wrap">{{ show(report.header.rawManifestSummary) }}</dd>
              </div>
            </dl>
            <div v-if="configRows.length > 0" class="config-block">
              <div class="config-head">
                <h3>config_effective_dates / config_sha256</h3>
                <button type="button" class="link-btn" @click="showFullSha = !showFullSha">
                  {{ showFullSha ? '收起完整 sha' : '展开完整 sha' }}
                </button>
              </div>
              <div class="table-wrap">
                <table class="data-table compact-table">
                  <thead>
                    <tr>
                      <th scope="col">配置项</th>
                      <th scope="col">生效日</th>
                      <th scope="col">sha256</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in configRows" :key="row.key">
                      <td>{{ row.key }}</td>
                      <td>{{ show(row.effectiveDate) }}</td>
                      <td class="mono sha-cell" :title="row.fullSha || ''">
                        {{ show(showFullSha ? row.fullSha : row.shortSha) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </details>
      </template>
    </template>

    <div
      v-if="expandedToken && expandedTokenRow"
      class="token-modal-backdrop"
      @click.self="closeTokenModal"
    >
      <div
        ref="tokenModalRef"
        class="token-modal token-detail-panel"
        role="dialog"
        aria-modal="true"
        :aria-label="`${tokenDisplayName(expandedTokenRow.token)} 余额变化明细`"
        tabindex="-1"
        @keydown.esc.prevent="closeTokenModal"
      >
        <header class="token-modal-head">
          <div class="token-modal-title">
            <h2>{{ tokenDisplayName(expandedTokenRow.token) }} 余额变化</h2>
            <span class="token-detail-current">
              当前数量 {{ formatDecimalText(expandedTokenRow.quantity) }} · 当前价值 {{ formatMoneyText(expandedTokenRow.valueU) }} U
            </span>
          </div>
          <button type="button" class="modal-close" aria-label="关闭余额变化明细" @click="closeTokenModal">
            关闭
          </button>
        </header>
        <p v-if="historyStatus === 'loading'" class="token-detail-loading">正在读取历史对比…</p>
        <template v-else-if="historyStatus === 'ready' && tokenDetail">
          <div class="token-modal-chart">
            <div class="token-chart-label">可用日余额走势（数量）</div>
            <EChartPanel v-if="tokenHistoryChartAvailable" :option="tokenHistoryOption" height="200px" />
            <p v-else class="change-empty">暂无历史对比</p>
          </div>
          <div class="token-change-grid">
            <div class="change-block">
              <span class="change-title">昨日余额变化</span>
              <template v-if="tokenDetail.previousDate && tokenDetail.previousChange.delta !== null">
                <div class="change-main">
                  <strong class="change-value" :class="trendClass(tokenDetail.previousChange.delta)">
                    {{ formatQuantitySigned(tokenDetail.previousChange.delta) }}
                  </strong>
                  <span class="change-pct" :class="trendClass(tokenDetail.previousChange.pct)">
                    {{ formatPctOrDash(tokenDetail.previousChange.pct) }}
                  </span>
                </div>
                <span class="change-note">
                  数量变化，相对 {{ tokenDetail.previousDate }}<template
                    v-if="tokenDetail.previousValueChange !== null"
                  > · 价值变化 {{ formatSignedAmount(tokenDetail.previousValueChange) }} U</template>
                </span>
              </template>
              <p v-else class="change-empty">暂无历史对比</p>
            </div>
            <div class="change-block">
              <span class="change-title">
                近 7 日余额变化
                <span v-if="tokenDetail.limitedHistory" class="history-badge">
                  仅 {{ tokenDetail.availableDays }} 日可用
                </span>
              </span>
              <template v-if="tokenDetail.earliestDate && tokenDetail.windowChange.delta !== null">
                <div class="change-main">
                  <strong class="change-value" :class="trendClass(tokenDetail.windowChange.delta)">
                    {{ formatQuantitySigned(tokenDetail.windowChange.delta) }}
                  </strong>
                  <span class="change-pct" :class="trendClass(tokenDetail.windowChange.pct)">
                    {{ formatPctOrDash(tokenDetail.windowChange.pct) }}
                  </span>
                </div>
                <span class="change-note">
                  数量变化，相对 {{ tokenDetail.earliestDate }}（可用 {{ tokenDetail.availableDays }} 日）
                </span>
              </template>
              <p v-else class="change-empty">暂无历史对比</p>
            </div>
          </div>
          <section class="token-account-distribution" aria-label="账号分布">
            <div class="token-account-head">
              <span class="token-chart-label">账号分布 / 各账号占比</span>
              <span class="token-account-count">持有账号 {{ tokenAccountDistribution.holderCount }} 个</span>
            </div>
            <template v-if="tokenAccountDistribution.holderCount === 0">
              <p class="change-empty">无账号分布数据</p>
            </template>
            <template v-else>
              <DonutShareChart
                :slices="tokenAccountDistribution.slices"
                center-label="代币合计 (U)"
                :center-value="formatMoneyText(expandedTokenRow.valueU)"
                legend-title="账号占比"
                legend-note="Top 7 与「其他」"
                value-label="价值 U"
                empty-text="暂无可视化数据"
                height="200px"
                compact
              />
              <ul class="token-account-list">
                <li v-for="holding in tokenAccountDistribution.holdings" :key="holding.key">
                  <span class="token-account-name">{{ holding.label }}</span>
                  <span class="token-account-qty">数量 {{ formatDecimalText(holding.quantity) }}</span>
                  <span class="token-account-value">{{ formatMoneyText(holding.valueU) }} U</span>
                  <span class="token-account-share">{{ formatSharePercent(holding.share) }}</span>
                </li>
              </ul>
            </template>
          </section>
        </template>
        <p v-else class="change-empty">暂无历史对比</p>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.zkfin2027-page {
  max-width: 1400px;
  margin: 0 auto;
  padding: 20px 24px 56px;
}

.top-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}

.toolbar-title {
  display: flex;
  align-items: baseline;
  gap: 10px;

  h1 {
    font-size: 26px;
    letter-spacing: -0.5px;
    line-height: 1.15;
  }
}

.toolbar-tag {
  color: #64748b;
  font-size: 12px;
  padding: 2px 8px;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
  background: #fff;
}

.toolbar-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
}

.date-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid #dbe6f4;
  border-radius: 9px;
  background: #f8fbff;
  color: #0f172a;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;

  strong {
    font-weight: 600;
  }
}

.date-chip-label {
  color: #64748b;
}

.date-chip-divider {
  width: 1px;
  height: 12px;
  background: #cbd5e1;
  margin: 0 2px;
}

.date-tools {
  display: flex;
  align-items: center;
  gap: 8px;
}

.date-label {
  color: #64748b;
  font-size: 12px;
}

.date-select {
  height: 34px;
  padding: 0 10px;
  border: 1px solid #dbe3ef;
  border-radius: 8px;
  background: #fff;
  color: #1e293b;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
  }
}

.loading-hint {
  color: #64748b;
  font-size: 12px;
}

.refresh-data-btn {
  height: 34px;
  padding: 0 12px;
  border: 1px solid #dbe3ef;
  border-radius: 8px;
  background: #fff;
  color: #475569;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: #93c5fd;
    color: #1d4ed8;
    background: #f8fbff;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
  }
}

.state-card {
  padding: 44px 24px;
  text-align: center;
  background: #fff;
  border: 1px dashed #cbd5e1;
  border-radius: 16px;
  color: #64748b;

  h2 {
    font-size: 18px;
    margin-bottom: 8px;
  }

  p {
    font-size: 13px;
    line-height: 1.7;
  }
}

.error-card {
  border-color: #fecaca;
  background: #fff7f7;
  color: #b91c1c;
}

.action-btn {
  margin-top: 14px;
  height: 34px;
  padding: 0 18px;
  border: 1px solid #bfdbfe;
  border-radius: 8px;
  background: #eff6ff;
  color: #1d4ed8;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    border-color: #93c5fd;
    background: #dbeafe;
  }
}

.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(280px, 1fr);
  gap: 28px;
  align-items: end;
  padding: 26px 30px;
  margin-bottom: 18px;
  border-radius: 20px;
  color: #eaf1ff;
  background:
    radial-gradient(120% 150% at 100% 0%, #1f426f 0%, #10233f 48%, #0b1830 100%);
  box-shadow: 0 16px 36px rgba(15, 34, 61, 0.18);
}

.hero-main {
  min-width: 0;
}

.hero-label {
  display: block;
  margin-bottom: 6px;
  color: #a9bfdd;
  font-size: 13px;
  font-weight: 500;
}

.hero-value {
  display: block;
  color: #ffffff;
  font-size: clamp(38px, 4.6vw, 56px);
  font-weight: 750;
  line-height: 1.06;
  letter-spacing: -1.4px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.hero-side {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  min-width: 0;
}

.hero-stat {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 13px 14px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.06);

  span {
    color: #a9bfdd;
    font-size: 12px;
    white-space: nowrap;
  }

  strong {
    color: #ffffff;
    font-size: 20px;
    font-weight: 650;
    line-height: 1.25;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
}

.hero-warning {
  grid-column: 1 / -1;
  margin-top: 2px;
  padding: 8px 11px;
  border: 1px solid rgba(245, 158, 11, 0.35);
  border-radius: 9px;
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
  font-size: 12px;
  line-height: 1.55;
}

.panel {
  min-width: 0;
  padding: 22px 24px;
  margin-bottom: 18px;
  background: #ffffff;
  border: 1px solid #e7eef7;
  border-radius: 16px;
  box-shadow: 0 4px 18px rgba(30, 64, 175, 0.045);
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;

  h2 {
    font-size: 17px;
    letter-spacing: 0.1px;
  }
}

.panel-sub {
  margin-top: 4px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
}

.tag-neutral {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #64748b;
  font-size: 11px;
  font-weight: 600;
  vertical-align: middle;
}

.table-wrap {
  width: 100%;
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 13px;

  th,
  td {
    padding: 9px 12px;
    text-align: left;
    border-bottom: 1px solid #eef2f7;
    vertical-align: top;
  }

  thead th {
    background: #f8fafc;
    color: #475569;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }

  tbody tr:hover td {
    background: #fafcff;
  }

  tfoot th,
  tfoot td {
    border-bottom: 0;
    border-top: 1px solid #dbe3ef;
    background: #f8fafc;
    font-weight: 600;
    color: #0f172a;
  }

  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .value-cell {
    color: #0f172a;
    font-weight: 600;
  }
}

.token-table {
  min-width: 560px;
}

.hidden-hint {
  margin: 10px 2px 0;
  color: #94a3b8;
  font-size: 12px;
}

.details-foot {
  display: flex;
  justify-content: flex-end;
  padding: 12px 2px 0;
}

.details-collapse-btn {
  padding: 5px 12px;
  border: 1px solid #dbe3ef;
  border-radius: 999px;
  background: #ffffff;
  color: #2563eb;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease;

  &:hover {
    border-color: #bfdbfe;
    background: #eff6ff;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
  }
}

.token-row {
  cursor: pointer;

  td {
    transition: background-color 0.12s ease;
  }

  &:hover td {
    background: #f7fbff;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: -2px;
  }

  &.is-expanded td {
    background: #f4f9ff;
  }
}

.token-row .token-cell {
  font-weight: 600;
  color: #0f172a;
}

.action-col {
  width: 84px;
  text-align: right;
  white-space: nowrap;
}

.action-cell {
  text-align: right;
  white-space: nowrap;
}

.row-detail-hint {
  color: #2563eb;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition: color 0.12s ease;
}

.token-row:hover .row-detail-hint,
.token-row:focus-visible .row-detail-hint,
.token-row.is-expanded .row-detail-hint {
  color: #1d4ed8;
  text-decoration: underline;
}

.share-cell {
  white-space: nowrap;
}

.share-bar {
  display: inline-block;
  width: 46px;
  height: 5px;
  margin-right: 8px;
  border-radius: 999px;
  background: #e2e8f0;
  vertical-align: middle;
  overflow: hidden;
}

.share-bar-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: #257de0;
}

.change-cell {
  font-variant-numeric: tabular-nums;
}

.change-num {
  &.positive {
    color: #dc2626;
    font-weight: 600;
  }

  &.negative {
    color: #059669;
    font-weight: 600;
  }

  &.neutral {
    color: #64748b;
  }
}

.token-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.46);
  backdrop-filter: blur(2px);
}

.token-modal {
  width: min(600px, 100%);
  max-height: calc(100vh - 32px);
  overflow-y: auto;
  padding: 18px 20px;
  border: 1px solid #e2eefc;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.28);
  outline: none;
}

.token-modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.token-modal-title {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;

  h2 {
    font-size: 17px;
    letter-spacing: 0.1px;
    overflow-wrap: anywhere;
  }
}

.modal-close {
  flex: none;
  height: 30px;
  padding: 0 12px;
  border: 1px solid #dbe3ef;
  border-radius: 8px;
  background: #ffffff;
  color: #475569;
  font-size: 12px;
  cursor: pointer;

  &:hover {
    border-color: #93c5fd;
    color: #1d4ed8;
    background: #f8fbff;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
  }
}

.token-modal-chart {
  padding: 10px 12px 8px;
  margin-bottom: 12px;
  border: 1px solid #eef2f7;
  border-radius: 10px;
  background: #fbfdff;
}

.token-chart-label {
  margin-bottom: 4px;
  color: #475569;
  font-size: 12px;
  font-weight: 600;
}

.token-detail-current {
  color: #64748b;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.token-detail-loading {
  color: #64748b;
  font-size: 12px;
}

.token-change-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.token-account-distribution {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #eef2f7;
}

.token-account-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 4px;
}

.token-account-count {
  color: #64748b;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.token-account-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: grid;
  gap: 4px;

  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto 56px;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 7px;
    background: #f8fafc;
    font-size: 12px;
  }
}

.token-account-name {
  color: #334155;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.token-account-qty {
  color: #64748b;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.token-account-value {
  color: #0f172a;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.token-account-share {
  color: #64748b;
  font-weight: 600;
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.change-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid #eef2f7;
  border-radius: 9px;
  background: #f8fafc;
}

.change-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  color: #475569;
  font-size: 12px;
  font-weight: 600;
}

.change-main {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 10px;
}

.change-value {
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;

  &.positive { color: #dc2626; }
  &.negative { color: #059669; }
  &.neutral { color: #0f172a; }
}

.change-pct {
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;

  &.positive { color: #dc2626; }
  &.negative { color: #059669; }
  &.neutral { color: #64748b; }
}

.change-note {
  color: #64748b;
  font-size: 11px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.change-empty {
  color: #94a3b8;
  font-size: 12px;
  margin: 0;
}

.history-badge {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 999px;
  background: #eef2ff;
  color: #4338ca;
  font-size: 11px;
  font-weight: 600;
}

.accounts-empty {
  padding: 18px 12px;
  text-align: center;
  color: #94a3b8;
  font-size: 13px;
  border: 1px dashed #dbe3ef;
  border-radius: 10px;
  background: #f8fafc;
}

.accounts-composition {
  margin-bottom: 14px;
}

.accounts-cards-section {
  padding-top: 10px;
  border-top: 1px solid #eef2f7;
}

.accounts-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 4px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #334155;
  font-size: 13px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;

  &:hover {
    color: #1d4ed8;
    background: #f8fbff;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
  }
}

.accounts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(460px, 1fr));
  gap: 12px;
  align-items: start;
  margin-top: 12px;
}

.account-card {
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid #e7eef7;
  border-radius: 12px;
  background: #fbfdff;
}

.account-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.account-ident {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.account-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.account-tag {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 999px;
  background: #eef4fb;
  color: #475569;
  font-size: 11px;
  font-weight: 600;
}

.account-name {
  color: #0f172a;
  font-size: 13px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.account-address {
  color: #94a3b8;
  font-size: 11px;
  overflow-wrap: anywhere;
  word-break: break-all;
}

.account-total {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  flex: none;

  span {
    color: #64748b;
    font-size: 11px;
  }

  strong {
    color: #0f172a;
    font-size: 16px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
}

.account-details {
  margin-top: 10px;
  border-top: 1px solid #eef2f7;
  padding-top: 8px;
}

.account-composition {
  margin-top: 4px;
}

.token-cell {
  font-weight: 500;
  overflow-wrap: anywhere;
}

.empty-cell {
  padding: 22px 12px;
  text-align: center;
  color: #94a3b8;
}

.sort-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;

  &:hover {
    color: #1d4ed8;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
    border-radius: 4px;
  }
}

.sort-ind {
  display: inline-block;
  min-width: 12px;
  color: #2563eb;
  font-size: 12px;
}

.total-label {
  text-align: right;
}

.liability-summary {
  display: grid;
  grid-template-columns: minmax(220px, 0.9fr) minmax(0, 1.5fr);
  gap: 22px;
  align-items: center;
  margin-bottom: 14px;
}

.liability-total {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 16px 18px;
  border-radius: 13px;
  background: #f8fafc;
  border: 1px solid #e8eef6;

  strong {
    color: #0f172a;
    font-size: 30px;
    font-weight: 750;
    line-height: 1.15;
    letter-spacing: -0.6px;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
}

.liability-total-label {
  color: #64748b;
  font-size: 12px;
  font-weight: 500;
}

.liability-breakdown {
  display: grid;
  gap: 13px;
  min-width: 0;
}

.breakdown-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 5px 12px;
}

.breakdown-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  grid-column: 1 / -1;

  strong {
    color: #0f172a;
    font-size: 14px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
}

.breakdown-label {
  color: #475569;
  font-size: 12px;

  em {
    color: #94a3b8;
    font-style: normal;
    font-size: 11px;
    margin-left: 4px;
  }
}

.breakdown-track {
  height: 8px;
  border-radius: 999px;
  background: #edf2f7;
  overflow: hidden;
}

.breakdown-fill {
  display: block;
  height: 100%;
  border-radius: 999px;

  &.other {
    background: #257de0;
  }

  &.negative {
    background: #f47230;
  }
}

.breakdown-share {
  color: #64748b;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.inline-warning {
  margin-bottom: 12px;
  padding: 8px 12px;
  border: 1px solid #fde68a;
  border-radius: 9px;
  background: #fffbeb;
  color: #92400e;
  font-size: 12px;
}

.liability-details,
.token-details,
.account-details,
.report-details {
  border-top: 1px solid #eef2f7;
  padding-top: 12px;

  > summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    cursor: pointer;
    color: #334155;
    font-size: 13px;
    font-weight: 600;
    padding: 4px 2px;
    user-select: none;

    &:focus-visible {
      outline: 2px solid #93c5fd;
      outline-offset: 2px;
      border-radius: 6px;
    }
  }
}

.summary-hint {
  color: #94a3b8;
  font-size: 11px;
  font-weight: 400;
}

.details-table-wrap {
  margin-top: 12px;
}

.liabilities-table {
  min-width: 860px;
}

.kind-negative {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 999px;
  background: #fff7ed;
  color: #c2410c;
  font-size: 11px;
  font-weight: 600;
}

.note-cell {
  min-width: 220px;
  max-width: 420px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.utility-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 18px;
  align-items: start;

  .panel {
    margin-bottom: 0;
  }

  &--single {
    grid-template-columns: minmax(0, 1fr);
  }
}

.pm-main-panel {
  margin-top: 18px;
}

.unpriced-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}

.unpriced-list li {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #f8fafc;
  font-size: 12px;
}

.unpriced-token {
  color: #334155;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  overflow-wrap: anywhere;
}

.unpriced-qty {
  color: #64748b;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.meta-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 10px 18px;
  margin: 0;

  &.compact {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin-bottom: 12px;
  }
}

.meta-item {
  min-width: 0;

  &.wide {
    grid-column: 1 / -1;
  }

  dt {
    color: #94a3b8;
    font-size: 11px;
    letter-spacing: 0.2px;
    margin-bottom: 2px;
  }

  dd {
    margin: 0;
    color: #1e293b;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.wrap {
  overflow-wrap: anywhere;
  word-break: break-word;
}

.alert-danger {
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid #fecaca;
  border-radius: 10px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.alert-warn {
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid #fde68a;
  border-radius: 10px;
  background: #fffbeb;
  color: #92400e;
  font-size: 12px;
}

.degrade-detail {
  color: #dc2626;
}

.compact-table {
  th,
  td {
    padding: 7px 10px;
  }
}

.report-details {
  margin-top: 18px;
  padding: 0;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  background: #f8fafc;
  color: #475569;

  > summary {
    padding: 13px 16px;
    font-weight: 600;
    color: #475569;
  }
}

.report-summary-title {
  font-size: 13px;
}

.report-summary-hint {
  color: #94a3b8;
  font-size: 11px;
  font-weight: 400;
  text-align: right;
}

.report-body {
  padding: 4px 16px 16px;
  border-top: 1px solid #e7edf5;
}

.config-block {
  margin-top: 14px;
}

.config-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;

  h3 {
    font-size: 12px;
    color: #64748b;
    font-weight: 600;
  }
}

.link-btn {
  border: 0;
  padding: 0;
  background: transparent;
  color: #2563eb;
  font-size: 12px;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
    border-radius: 4px;
  }
}

.sha-cell {
  overflow-wrap: anywhere;
  word-break: break-all;
}

@media (max-width: 1080px) {
  .hero {
    grid-template-columns: 1fr;
    gap: 18px;
    align-items: stretch;
  }

  .liability-summary {
    grid-template-columns: 1fr;
    gap: 16px;
  }

  .utility-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 760px) {
  .zkfin2027-page {
    padding: 14px 14px 40px;
  }

  .top-toolbar {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }

  .toolbar-right {
    width: 100%;
    justify-content: space-between;
  }

  .hero {
    padding: 20px;
    border-radius: 16px;
  }

  .hero-value {
    font-size: 36px;
    letter-spacing: -0.8px;
  }

  .hero-stat strong {
    font-size: 17px;
  }

  .panel {
    padding: 18px 16px;
    border-radius: 14px;
  }

  .panel-head h2 {
    font-size: 16px;
  }

  .liability-total strong {
    font-size: 26px;
  }

  .token-change-grid {
    grid-template-columns: 1fr;
  }

  .token-account-list li {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .token-account-share {
    grid-column: 2;
    grid-row: 1;
  }

  .token-account-qty {
    grid-column: 1;
    grid-row: 2;
  }

  .token-account-value {
    grid-column: 2;
    grid-row: 2;
    text-align: right;
  }

  .token-modal-backdrop {
    padding: 10px;
  }

  .token-modal {
    padding: 16px;
    max-height: calc(100vh - 20px);
  }

  .token-modal-title h2 {
    font-size: 16px;
  }

  .accounts-grid {
    grid-template-columns: 1fr;
  }

  .account-head {
    flex-wrap: wrap;
  }

  .account-total {
    align-items: flex-start;
  }

  .meta-grid.compact {
    grid-template-columns: 1fr;
  }

  .report-summary-hint {
    display: none;
  }
}
</style>
