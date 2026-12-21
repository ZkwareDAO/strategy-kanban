<script setup lang="ts">
import { computed } from 'vue'
import type { EChartsOption } from 'echarts'
import CardShell from './CardShell.vue'
import MetricStrip from './MetricStrip.vue'
import EChartPanel from '@/components/charts/EChartPanel.vue'
import type { DashboardCard, ZkfinCardData } from '@/services/dailyDashboard'
import { formatAmount, formatPct, formatSignedAmount, trendClass } from '@/utils/numberFormat'

const props = defineProps<{ card: DashboardCard<ZkfinCardData>; day: string; emptyText?: string }>()
defineEmits<{ retry: [] }>()

const metrics = computed(() => {
  const data = props.card.data
  if (!data) return []
  return [
    { label: '总资产', value: formatAmount(data.totalAssets) },
    { label: '净资产', value: formatAmount(data.netAssets) },
    { label: '总负债', value: formatAmount(data.totalDebts) },
    {
      label: '净资产日变动',
      value: formatSignedAmount(data.netAssetsChange),
      tone: trendClass(data.netAssetsChange),
      hint: formatPct(data.netAssetsChangePct, true),
    },
    {
      label: '风险提示',
      value: data.riskCount === null ? '—' : String(data.riskCount),
      hint: data.risksError ? '读取失败' : undefined,
    },
  ]
})

const trendOption = computed<EChartsOption>(() => ({
  grid: { left: 4, right: 4, top: 8, bottom: 4 },
  xAxis: { type: 'category', show: false, boundaryGap: false },
  yAxis: { type: 'value', show: false, scale: true },
  tooltip: { trigger: 'axis', valueFormatter: (value: unknown) => formatAmount(Number(value)) },
  series: [{
    type: 'line',
    data: props.card.data?.trend ?? [],
    showSymbol: false,
    smooth: false,
    lineStyle: { width: 2, color: '#2563eb' },
    areaStyle: { color: 'rgba(37, 99, 235, 0.09)' },
  }],
}))

const zkfinQuery = computed(() => ({ date: props.day }))
</script>

<template>
  <CardShell
    title="D · 当日 zkfin"
    :card="card"
    :link-to="{ path: '/zkfin', query: zkfinQuery }"
    link-text="查看 zkfin 看板"
    :updated-at="card.data?.updatedAt || card.data?.summary?.capturedAt"
    :empty-text="emptyText"
    @retry="$emit('retry')"
  >
    <MetricStrip :metrics="metrics" />
    <div class="trend-block">
      <div class="section-label">近 30 个可用日净资产</div>
      <EChartPanel v-if="(card.data?.trend.length || 0) > 1" :option="trendOption" height="86px" />
      <p v-else class="muted">趋势数据不足</p>
    </div>
    <div class="movers">
      <div class="section-label">组合异动 Top 3</div>
      <div v-for="mover in card.data?.movers.slice(0, 3)" :key="mover.portfolio" class="mover-row">
        <span>{{ mover.portfolio }}</span>
        <strong :class="trendClass(mover.change1dPct)">
          {{ formatPct(mover.change1dPct, true) }}
        </strong>
      </div>
      <p v-if="!card.data?.movers.length" class="muted">暂无组合异动结构数据</p>
    </div>
    <div class="analysis-links">
      <router-link :to="{ path: '/zkfin', query: zkfinQuery, hash: '#analysis' }">
        {{ card.data?.analysis ? '当日对比分析' : '分析未产出 / 未知' }}
      </router-link>
      <router-link :to="{ path: '/zkfin', query: zkfinQuery, hash: '#risk' }">
        风险明细 →
      </router-link>
    </div>
  </CardShell>
</template>

<style scoped>
.trend-block, .movers { display: flex; flex-direction: column; gap: 4px; }
.section-label { color: #94a3b8; font-size: 12px; }
.mover-row { display: flex; justify-content: space-between; padding: 5px 2px; font-size: 13px; color: #475569; }
.mover-row strong { font-variant-numeric: tabular-nums; }
.analysis-links { display: flex; justify-content: space-between; gap: 12px; margin-top: auto; padding-top: 8px; font-size: 12px; }
.muted { color: #94a3b8; font-size: 12px; }
.positive { color: #dc2626; }
.negative { color: #059669; }
</style>
