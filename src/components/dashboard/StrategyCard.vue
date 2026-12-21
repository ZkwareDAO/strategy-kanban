<script setup lang="ts">
import { computed } from 'vue'
import CardShell from './CardShell.vue'
import MetricStrip from './MetricStrip.vue'
import type { DashboardCard, StrategyCardData } from '@/services/dailyDashboard'
import { compactToIsoDate, formatPnl, formatPct, trendClass } from '@/utils/numberFormat'
import { formatStrategyName } from '@/utils/display'

const props = defineProps<{ card: DashboardCard<StrategyCardData>; day: string; emptyText?: string }>()
defineEmits<{ retry: [] }>()

const metrics = computed(() => {
  const data = props.card.data
  if (!data) return []
  return [
    { label: '策略数', value: String(data.strategies) },
    { label: '已实现盈亏', value: formatPnl(data.totalPnl, true), tone: trendClass(data.totalPnl) },
    { label: '已平仓', value: String(data.closedTrades), hint: `盈 ${data.winningTrades} / 亏 ${data.losingTrades}` },
    { label: '胜率', value: formatPct(data.winRate) },
    { label: '持仓浮盈', value: formatPnl(data.floatingPnl, true), tone: trendClass(data.floatingPnl), hint: `${data.openPositions} 笔持仓` },
  ]
})

const detailQuery = computed(() => ({
  date: props.day,
}))
</script>

<template>
  <CardShell
    title="A · 策略每日收益"
    :card="card"
    :link-to="{ path: '/strategy', query: { tab: 'live', ...detailQuery } }"
    link-text="查看每日收益"
    :empty-text="emptyText"
    @retry="$emit('retry')"
  >
    <MetricStrip :metrics="metrics" />
    <div class="mini-table">
      <div v-for="row in card.data?.rows" :key="row.strategy" class="mini-row">
        <router-link
          :to="{
            name: 'PerformanceDetail',
            params: { strategyName: row.strategy },
            query: {
              from: compactToIsoDate(day),
              to: compactToIsoDate(day),
              from_tab: 'live',
            },
          }"
          class="strategy-name"
        >
          {{ formatStrategyName(row.strategy) }}
        </router-link>
        <span>{{ row.trades }} 笔 · 胜率 {{ formatPct(row.winRate) }}</span>
        <strong :class="trendClass(row.totalPnl)">{{ formatPnl(row.totalPnl, true) }}</strong>
      </div>
      <p v-if="!card.data?.rows.length" class="muted">当日已平仓交易为 0</p>
    </div>
  </CardShell>
</template>

<style scoped>
.mini-table { display: flex; flex-direction: column; gap: 4px; }
.mini-row {
  display: grid;
  grid-template-columns: minmax(120px, 1.4fr) minmax(130px, 1fr) 92px;
  align-items: center;
  gap: 10px;
  padding: 8px 4px;
  border-top: 1px solid #f1f5f9;
  font-size: 12px;
  color: #64748b;
}
.strategy-name { color: #334155; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-row strong { text-align: right; font-variant-numeric: tabular-nums; }
.positive { color: #dc2626; }
.negative { color: #059669; }
.muted { color: #94a3b8; font-size: 13px; padding: 8px 4px; }
</style>
