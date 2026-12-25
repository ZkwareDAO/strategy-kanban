<script setup lang="ts">
import { computed } from 'vue'
import type { EChartsOption } from 'echarts'
import CardShell from './CardShell.vue'
import MetricStrip from './MetricStrip.vue'
import EChartPanel from '@/components/charts/EChartPanel.vue'
import type { DashboardCard } from '@/services/dailyDashboard'
import type { Zkfin2027CardData } from '@/services/zkfin2027Card'
import { formatAmount, formatPct, formatSignedAmount, trendClass } from '@/utils/numberFormat'

const props = defineProps<{ card: DashboardCard<Zkfin2027CardData>; day: string }>()
defineEmits<{ retry: [] }>()

const data = computed(() => props.card.data)

function formatU(value: string | null): string {
  if (value === null || value === '') return '—'
  const number = Number(value)
  return Number.isFinite(number) ? formatAmount(number) : '—'
}

const metrics = computed(() => {
  const current = data.value
  if (!current?.available) return []
  return [
    { label: '总资产 (U)', value: formatU(current.totalAssetsU) },
    { label: '净资产 (U)', value: formatU(current.netAssetsU) },
    { label: '总负债 (U)', value: formatU(current.totalLiabilitiesU) },
    {
      label: '净资产日变动',
      value: formatSignedAmount(current.netAssetsChangeU),
      tone: trendClass(current.netAssetsChangeU),
      hint: current.netAssetsChangePct === null
        ? undefined
        : formatPct(current.netAssetsChangePct, true),
    },
    { label: '未定价代币', value: String(current.unpricedCount) },
  ]
})

const trendPoints = computed(() => data.value?.trend ?? [])
const validTrendCount = computed(() => trendPoints.value.filter((point) => point.value !== null).length)

const trendOption = computed<EChartsOption>(() => ({
  grid: { left: 4, right: 4, top: 8, bottom: 4 },
  xAxis: {
    type: 'category',
    show: false,
    boundaryGap: false,
    data: trendPoints.value.map((point) => point.date),
  },
  yAxis: { type: 'value', show: false, scale: true },
  tooltip: {
    trigger: 'axis',
    valueFormatter: (value: unknown) => (
      value === null || value === undefined || value === ''
        ? '—'
        : formatAmount(Number(value))
    ),
  },
  series: [{
    type: 'line',
    data: trendPoints.value.map((point) => point.value),
    showSymbol: false,
    connectNulls: false,
    smooth: false,
    lineStyle: { width: 2, color: '#2563eb' },
    areaStyle: { color: 'rgba(37, 99, 235, 0.09)' },
  }],
}))

const fallbackNote = computed(() => {
  const current = data.value
  if (!current?.available || !current.fallback) return ''
  return `所选 ${current.requestedDate} 无数据，当前显示最新日期 ${current.displayDate}`
})

const updatedAt = computed(() => {
  const current = data.value
  if (!current?.available) return undefined
  return `${current.displayDate ?? ''}${current.dataTimepoint ? ` ${current.dataTimepoint}` : ''}`.trim()
})
</script>

<template>
  <CardShell
    title="zkfin2027"
    :card="card"
    :link-to="{ path: '/zkfin2027' }"
    link-text="查看 zkfin2027 页"
    :updated-at="updatedAt"
    @retry="$emit('retry')"
  >
    <template v-if="data?.available">
      <div class="zkfin2027-meta">
        <span>数据日期：{{ data.displayDate ?? '—' }}</span>
        <span>数据时点：{{ data.dataTimepoint ?? '—' }}</span>
      </div>
      <p v-if="data.fallback" class="fallback-note">{{ fallbackNote }}</p>
      <MetricStrip :metrics="metrics" />
      <p v-if="data.liabilitiesPending" class="pending-hint">
        liabilities_pending = true：负债明细存在待处理项，总资产/负债/净资产仅供参考。
      </p>
      <div
        class="trend-block"
        :data-point-count="trendPoints.length"
        :data-valid-count="validTrendCount"
      >
        <div class="section-label">近 30 个可用日净资产</div>
        <EChartPanel v-if="validTrendCount > 1" :option="trendOption" height="86px" />
        <p v-else class="muted">
          {{ validTrendCount === 1 ? '可用数据不足（仅 1 个有效净资产点）' : '暂无趋势数据' }}
        </p>
      </div>
    </template>
    <div v-else class="empty-state">
      <p>暂无 zkfin2027 数据</p>
      <p class="empty-sub">未找到 index.json 或所选日期的 report.json。</p>
    </div>
  </CardShell>
</template>

<style scoped lang="scss">
.zkfin2027-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  color: #475569;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.fallback-note {
  padding: 6px 9px;
  border-radius: 8px;
  background: #fffbeb;
  color: #92400e;
  font-size: 12px;
  line-height: 1.5;
}

.pending-hint {
  padding: 6px 9px;
  border-radius: 8px;
  background: #fff7ed;
  color: #c2410c;
  font-size: 12px;
  line-height: 1.5;
}

.trend-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.section-label {
  color: #94a3b8;
  font-size: 12px;
}

.muted {
  color: #94a3b8;
  font-size: 12px;
}

.empty-state {
  flex: 1;
  min-height: 140px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: #64748b;
  text-align: center;
}

.empty-sub {
  color: #94a3b8;
  font-size: 12px;
}
</style>
