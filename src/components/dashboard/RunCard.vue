<script setup lang="ts">
import { computed } from 'vue'
import CardShell from './CardShell.vue'
import MetricStrip from './MetricStrip.vue'
import type { DashboardCard, ReplayCardData } from '@/services/dailyDashboard'
import { formatPct, trendClass } from '@/utils/numberFormat'
import { formatSymbol } from '@/utils/display'

const props = defineProps<{
  mode: 'replay' | 'discovery'
  card: DashboardCard<ReplayCardData>
  day: string
  emptyText?: string
}>()
defineEmits<{ retry: [] }>()

const title = computed(() => props.mode === 'replay' ? 'B · 每日回放' : 'C · 单日策略发现')
const tab = computed(() => props.mode === 'replay' ? 'replay' : 'discovery')
const linkText = computed(() => props.mode === 'replay' ? '查看每日回放' : '查看策略发现')
const metrics = computed(() => {
  const data = props.card.data
  if (!data) return []
  return [
    { label: '策略数', value: String(data.strategies), hint: `${data.batches} 组` },
    { label: '平均 ROE', value: formatPct(data.averageRoe), tone: trendClass(data.averageRoe) },
    { label: '最佳 ROE', value: formatPct(data.bestRoe), tone: trendClass(data.bestRoe) },
    { label: '覆盖标的', value: String(data.symbols) },
    ...(props.mode === 'replay'
      ? [{ label: '信号数', value: String(data.signals) }]
      : []),
  ]
})
</script>

<template>
  <CardShell
    :title="title"
    :card="card"
    :link-to="{ path: '/strategy', query: { tab, date: day } }"
    :link-text="linkText"
    :empty-text="emptyText"
    @retry="$emit('retry')"
  >
    <MetricStrip :metrics="metrics" />
    <div class="run-list">
      <div v-for="group in card.data?.groups" :key="`${group.strategy}-${group.batch_id}`" class="run-row">
        <div class="run-name">
          <strong>{{ group.strategy }}</strong>
          <span>{{ group.symbols.slice(0, 3).map(formatSymbol).join(' / ') }}</span>
        </div>
        <div class="run-numbers">
          <span>均 {{ formatPct(group.avg_roe) }}</span>
          <strong :class="trendClass(group.best_roe)">佳 {{ formatPct(group.best_roe) }}</strong>
        </div>
      </div>
      <p v-if="card.data?.emptyStrategies" class="empty-note">
        另有 {{ card.data.emptyStrategies }} 个无信号回测分组已隐藏
      </p>
      <p v-else-if="!card.data?.groups.length" class="empty-note">当日有运行记录，但没有触发信号的策略</p>
    </div>
  </CardShell>
</template>

<style scoped>
.run-list { display: flex; flex-direction: column; gap: 3px; }
.run-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 4px;
  border-top: 1px solid #f1f5f9;
  font-size: 12px;
}
.run-name { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.run-name strong { color: #334155; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.run-name span, .run-numbers span { color: #94a3b8; }
.run-numbers { display: flex; align-items: center; gap: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.run-numbers strong { min-width: 74px; text-align: right; }
.positive { color: #dc2626; }
.negative { color: #059669; }
.empty-note { color: #94a3b8; font-size: 12px; padding: 8px 4px; }
</style>
