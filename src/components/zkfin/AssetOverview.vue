<script setup lang="ts">
import { computed, ref } from 'vue'
import type { EChartsOption } from 'echarts'
import EChartPanel from '@/components/charts/EChartPanel.vue'
import type { ZkfinDailyRow, ZkfinSummary } from '@/models/zkfin'
import {
  buildCurrencyBreakdown,
  filterTrendRows,
  resolveRangeChange,
} from '@/services/zkfinDashboard'
import { formatAmount, formatPct, formatSignedAmount, trendClass } from '@/utils/numberFormat'

const props = defineProps<{
  rows: ZkfinDailyRow[]
  current: ZkfinDailyRow | null
  summary: ZkfinSummary | null
  currentDate: string
  summaryError?: string
  assetError?: string
  seriesError?: string
  ytdError?: string
  ytdBase?: ZkfinDailyRow | null
  seriesLoading?: boolean
  range?: 7 | 30 | 90
  legacy?: boolean
}>()

const emit = defineEmits<{
  'update:range': [range: 7 | 30 | 90]
  retry: []
}>()
const localRange = ref<7 | 30 | 90>(30)
const trendDays = computed<7 | 30 | 90 | 365>({
  get: () => props.range ?? localRange.value,
  set: (value) => {
    const next: 7 | 30 | 90 = value === 7 || value === 90 ? value : 30
    localRange.value = next
    emit('update:range', next)
  },
})
const ranges = [
  { key: '7d', label: '近 7 日', days: 7 },
  { key: '30d', label: '近 30 日', days: 30 },
  { key: '90d', label: '近 90 日', days: 90 },
  { key: 'ytd', label: '年初至今', days: 'ytd' },
] as const

const coreMetrics = computed(() => {
  const row = props.current
  return [
    {
      label: '总资产 (U)',
      value: formatAmount(row?.totalAssets ?? props.summary?.totalAssets),
      change: row?.totalAssetsChange ?? props.summary?.changes['1d']?.totalAssets?.amount,
      pct: row?.totalAssetsChangePct ?? props.summary?.changes['1d']?.totalAssets?.pct,
    },
    {
      label: '净资产 (U)',
      value: formatAmount(row?.netAssets ?? props.summary?.netAssets),
      change: row?.netAssetsChange ?? props.summary?.changes['1d']?.netAssets?.amount,
      pct: row?.netAssetsChangePct ?? props.summary?.changes['1d']?.netAssets?.pct,
    },
    {
      label: '总负债 (U)',
      value: formatAmount(row?.totalDebts ?? props.summary?.totalDebts),
      change: row?.totalDebtsChange ?? props.summary?.changes['1d']?.totalDebts?.amount,
      pct: row?.totalDebtsChangePct ?? props.summary?.changes['1d']?.totalDebts?.pct,
    },
  ]
})

const rangeRows = computed(() => ranges.map((range) => {
  // 上一年末基期只允许 YTD 行使用；非 YTD 仅按本区间窗口计算，避免误用 YTD 点。
  const rows = range.key === 'ytd' && props.ytdBase
    ? [...props.rows, props.ytdBase]
    : props.rows
  const net = resolveRangeChange(rows, props.currentDate, range.key, 'netAssets', props.summary)
  const assets = resolveRangeChange(rows, props.currentDate, range.key, 'totalAssets', props.summary)
  return { ...range, net, assets }
}))
const seriesHint = computed(() => props.legacy
  ? '真实库无日期索引；区间与趋势按所选日期向前读取（缺失日不补 0）'
  : '')
const trendOptions = computed<Array<7 | 30 | 90 | 365>>(() =>
  props.legacy ? [7, 30, 90] : [7, 30, 90, 365],
)

const trendRows = computed(() => filterTrendRows(props.rows, props.currentDate, trendDays.value))
const trendOption = computed<EChartsOption>(() => ({
  color: ['#2563eb', '#dc2626', '#059669'],
  tooltip: { trigger: 'axis' },
  legend: { top: 0, right: 8, data: ['总资产', '净资产', '总负债'] },
  grid: { left: 70, right: 24, top: 42, bottom: 42 },
  xAxis: {
    type: 'category',
    data: trendRows.value.map((row) => row.date),
    boundaryGap: false,
  },
  yAxis: {
    type: 'value',
    scale: true,
    axisLabel: { formatter: (value: number) => `${Math.round(value / 10000)}万` },
  },
  dataZoom: trendRows.value.length > 30 ? [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }] : undefined,
  series: [
    { name: '总资产', type: 'line', smooth: false, showSymbol: false, connectNulls: false, data: trendRows.value.map((row) => row.totalAssets) },
    { name: '净资产', type: 'line', smooth: false, showSymbol: false, connectNulls: false, data: trendRows.value.map((row) => row.netAssets) },
    { name: '总负债', type: 'line', smooth: false, showSymbol: false, connectNulls: false, data: trendRows.value.map((row) => row.totalDebts) },
  ],
}))

const currencies = computed(() => buildCurrencyBreakdown(props.summary, props.current))
const currencyOption = computed<EChartsOption>(() => ({
  tooltip: { trigger: 'item', formatter: '{b}: {c} U ({d}%)' },
  legend: { bottom: 0 },
  series: [{
    type: 'pie',
    radius: ['46%', '70%'],
    center: ['50%', '44%'],
    avoidLabelOverlap: true,
    label: { show: false },
    data: currencies.value.flatMap((item) => item.valueUsdt === null
      ? []
      : [{ name: item.currency.toUpperCase(), value: item.valueUsdt }]),
  }],
}))
</script>

<template>
  <div class="overview-tab">
    <div v-if="assetError" class="block-error" role="alert">
      <span>{{ assetError }}</span>
      <button type="button" @click="emit('retry')">重试</button>
    </div>
    <div v-if="seriesError" class="block-error" role="alert">
      <span>{{ seriesError }}</span>
      <button type="button" @click="emit('retry')">重试</button>
    </div>
    <div v-if="ytdError" class="block-error" role="alert">
      <span>{{ ytdError }}</span>
      <button type="button" @click="emit('retry')">重试</button>
    </div>
    <div v-if="summaryError" class="block-error" role="alert">
      {{ summaryError }}；{{ legacy ? '区间与趋势仍按所选日期的 asset-report 读取。' : '区间与趋势仍可使用 daily_summary 数据。' }}
    </div>
    <section class="core-grid">
      <article v-for="metric in coreMetrics" :key="metric.label" class="core-card">
        <span>{{ metric.label }}</span>
        <strong>{{ metric.value }}</strong>
        <div class="day-change" :class="trendClass(metric.change)">
          <span>日变动 {{ formatSignedAmount(metric.change) }}</span>
          <span>{{ formatPct(metric.pct, true) }}</span>
        </div>
      </article>
    </section>

    <section class="panel">
      <div class="panel-heading">
        <h2>区间变动</h2>
        <span>以区间前一可用日为基期，不足显示 —</span>
      </div>
      <div class="range-table-wrap">
        <table class="range-table">
          <thead>
            <tr><th>区间</th><th>净资产变动 (U)</th><th>净资产幅度</th><th>总资产变动 (U)</th><th>总资产幅度</th></tr>
          </thead>
          <tbody>
            <tr v-if="legacy && seriesLoading && !rows.length">
              <td colspan="5" class="empty-copy">区间数据加载中…</td>
            </tr>
            <tr v-else-if="legacy && !seriesLoading && !rows.length">
              <td colspan="5" class="empty-copy">所选日期暂无区间数据</td>
            </tr>
            <template v-else>
              <tr v-for="range in rangeRows" :key="range.key">
                <td>{{ range.label }}</td>
                <td :class="trendClass(range.net?.amount)">{{ formatSignedAmount(range.net?.amount) }}</td>
                <td :class="trendClass(range.net?.amount)">{{ formatPct(range.net?.pct, true) }}</td>
                <td :class="trendClass(range.assets?.amount)">{{ formatSignedAmount(range.assets?.amount) }}</td>
                <td :class="trendClass(range.assets?.amount)">{{ formatPct(range.assets?.pct, true) }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel">
      <div class="panel-heading">
        <div>
          <h2>资产趋势</h2>
          <span v-if="seriesHint">{{ seriesHint }}</span>
        </div>
        <div class="segmented">
          <button
            v-for="option in trendOptions"
            :key="option"
            type="button"
            :class="{ active: trendDays === option }"
            @click="trendDays = option"
          >
            {{ option === 365 ? '1Y' : `${option}D` }}
          </button>
        </div>
      </div>
      <EChartPanel v-if="trendRows.length" :option="trendOption" height="360px" />
      <p v-else class="empty-copy">{{ seriesLoading ? '趋势数据加载中…' : '所选范围暂无趋势数据' }}</p>
    </section>

    <section class="panel">
      <div class="panel-heading">
        <h2>币种结构</h2>
        <span>{{ legacy ? '金额单位 U；占比按已映射币种合计计算（非总资产占比）' : '金额单位 U；比率按结构化字段或当日币种市值降级计算' }}</span>
      </div>
      <div v-if="currencies.length" class="currency-layout">
        <EChartPanel :option="currencyOption" height="280px" />
        <div class="table-wrap">
          <table>
            <thead><tr><th>币种</th><th>金额 (U)</th><th>占比</th><th>日变动</th></tr></thead>
            <tbody>
              <tr v-for="currency in currencies" :key="currency.currency">
                <td class="currency-name">{{ currency.currency.toUpperCase() }}</td>
                <td>{{ formatAmount(currency.valueUsdt) }}</td>
                <td>{{ formatPct(currency.ratio) }}</td>
                <td :class="trendClass(currency.change1dPct)">{{ formatPct(currency.change1dPct, true) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p v-else class="empty-copy">当日暂无币种结构数据</p>
    </section>
  </div>
</template>

<style scoped lang="scss">
.overview-tab { display: flex; flex-direction: column; gap: 18px; }
.block-error { padding: 10px 14px; border: 1px solid #fecaca; border-radius: 9px; background: #fef2f2; color: #b91c1c; font-size: 13px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.block-error button { border: 1px solid #fca5a5; background: white; color: #b91c1c; border-radius: 6px; padding: 3px 10px; cursor: pointer; }
.core-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.core-card {
  padding: 22px;
  border-radius: 14px;
  background: linear-gradient(145deg, #ffffff, #f8fbff);
  border: 1px solid #e6eef8;
  box-shadow: 0 5px 18px rgba(30, 64, 175, 0.05);

  > span { color: #64748b; font-size: 13px; }
  > strong { display: block; margin: 8px 0 10px; font-size: 28px; font-variant-numeric: tabular-nums; }
}
.day-change { display: flex; gap: 12px; font-size: 12px; font-variant-numeric: tabular-nums; }
.panel { padding: 20px 22px; background: white; border: 1px solid #eaf0f7; border-radius: 14px; }
.panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 16px; }
.panel-heading h2 { font-size: 16px; }
.panel-heading span { color: #94a3b8; font-size: 12px; }
.segmented { display: flex; padding: 3px; background: #f1f5f9; border-radius: 8px; }
.segmented button { border: 0; background: transparent; padding: 5px 12px; border-radius: 6px; color: #64748b; cursor: pointer; }
.segmented button.active { background: white; color: #2563eb; box-shadow: 0 1px 4px rgba(15, 23, 42, 0.1); }
.range-table-wrap, .table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { padding: 11px 12px; border-bottom: 1px solid #f1f5f9; text-align: right; white-space: nowrap; }
th:first-child, td:first-child { text-align: left; }
th { color: #64748b; background: #f8fafc; font-weight: 600; }
.currency-layout { display: grid; grid-template-columns: minmax(280px, 0.9fr) minmax(360px, 1.4fr); align-items: center; gap: 24px; }
.currency-name { font-weight: 700; color: #334155; }
.empty-copy { padding: 32px; text-align: center; color: #94a3b8; }
.positive { color: #dc2626; }
.negative { color: #059669; }
.neutral { color: #64748b; }
@media (max-width: 1050px) {
  .core-grid { grid-template-columns: 1fr; }
  .currency-layout { grid-template-columns: 1fr; }
}
</style>
