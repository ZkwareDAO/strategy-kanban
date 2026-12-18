<template>
  <div class="strategy-overview">
    <!-- Header -->
    <div class="header">
      <h1>策略看板</h1>
    </div>

    <!-- 模式切换 -->
    <el-tabs v-model="activeTab" class="mode-tabs">
      <el-tab-pane label="每日收益" name="live" />
      <el-tab-pane label="每日回放" name="replay" />
      <el-tab-pane label="区间统计" name="performance" />
      <el-tab-pane label="策略发现" name="discovery" />
    </el-tabs>

    <!-- 回测详情 -->
    <backtest-overview v-if="activeTab === 'discovery'" />

    <!-- 每日回放 -->
    <daily-replay-overview v-else-if="activeTab === 'replay'" />

    <!-- 策略表现 -->
    <performance-overview v-else-if="activeTab === 'performance'" />

    <!-- 策略表格 -->
    <template v-else>
      <div v-if="strategyStore.loading" class="loading">加载中...</div>
      <strategy-list
        v-else
        :summaries="strategyStore.strategySummaries"
        :runtimes="strategyStore.runtimes"
        :positions="strategyStore.positions"
        :performances="performanceMap"
        :selected-date="selectedDate"
        @view-position="handleViewPosition"
        @view-performance="handleViewPerformance"
        @date-change="handleDateChange"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useStrategyStore } from '@/stores/strategy'
import { useAppStore } from '@/stores/app'
import { loadOrderPositions } from '@/services/livePerformance'
import { getLatestCatalogDay } from '@/services/catalog'
import { dataRepository } from '@/data'
import { notifyDomainChange, refreshBus } from '@/services/refreshBus'
import { useAutoRefresh } from '@/services/autoRefresh'
import { splitRealizedAndOpen } from '@/utils/positionSplit'
import type { StrategyPerformance, OrderPosition } from '@/models/performance'
import StrategyList from '@/components/strategy/StrategyList.vue'
import BacktestOverview from '@/components/BacktestOverview.vue'
import PerformanceOverview from '@/components/PerformanceOverview.vue'
import DailyReplayOverview from '@/components/DailyReplayOverview.vue'

const router = useRouter()
const route = useRoute()
const strategyStore = useStrategyStore()
const appStore = useAppStore()

type StrategyTab = 'live' | 'replay' | 'performance' | 'discovery'

function normalizeTab(value: unknown): StrategyTab {
  if (value === 'replay' || value === 'performance' || value === 'discovery') return value
  if (value === 'backtest') return 'discovery'
  return 'live'
}

function validDate(value: unknown): string {
  return typeof value === 'string' && /^\d{8}$/.test(value) ? value : ''
}

const initialDate = validDate(route.query.date) || appStore.date
if (validDate(initialDate)) appStore.setDate(initialDate)

const selectedDate = ref(validDate(initialDate))
const activeTab = ref<StrategyTab>(normalizeTab(route.query.tab))
const orderPositions = ref<OrderPosition[]>([])

/**
 * 按策略目录名聚合的绩效数据（key = dir_name，如 DEMO_TREND_B_4H_2）
 *
 * 已平仓与持仓中分离统计：持仓中的交易尚未完成，其 pnl_value 是随行情浮动的
 * 未实现盈亏，计入 total_pnl/win_rate 会污染已实现指标，故单列
 * open_trades/floating_pnl。拆分口径由 utils/positionSplit 统一提供，
 * 与「区间统计」「策略详情」共用同一份定义——三处曾各写一遍并漂移过。
 */
const performanceMap = computed<Record<string, StrategyPerformance>>(() => {
  const map = new Map<string, StrategyPerformance>()
  const { realized, open } = splitRealizedAndOpen(orderPositions.value)

  /** 取出（或初始化）该策略目录的聚合桶 */
  function bucketFor(dirName: string): StrategyPerformance {
    let perf = map.get(dirName)
    if (!perf) {
      perf = { strategy_name: dirName, total_trades: 0, winning_trades: 0, losing_trades: 0, win_rate: 0, total_pnl: 0, max_leverage: 1, mode: 'live', open_trades: 0, floating_pnl: 0 }
      map.set(dirName, perf)
    }
    return perf
  }

  for (const p of realized) {
    const perf = bucketFor(p.strategy_name)
    perf.total_trades++
    if (p.pnl_value > 0) perf.winning_trades++
    else if (p.pnl_value < 0) perf.losing_trades++
    perf.total_pnl += p.pnl_value
    if (p.leverage > perf.max_leverage) perf.max_leverage = p.leverage
  }

  for (const p of open) {
    const perf = bucketFor(p.strategy_name)
    perf.open_trades = (perf.open_trades ?? 0) + 1
    perf.floating_pnl = (perf.floating_pnl ?? 0) + p.pnl_value
  }

  for (const perf of map.values()) {
    perf.win_rate = perf.total_trades > 0 ? perf.winning_trades / perf.total_trades : 0
  }
  return Object.fromEntries(map)
})

async function loadPerformance(date: string) {
  // 当日 manifest 里的策略目录；live_positions.csv 是策略级文件，按策略一次取回
  const strategies = [...new Set(strategyStore.runtimes.map((runtime) => runtime.strategy))]
  if (strategies.length === 0) {
    orderPositions.value = []
    return
  }
  orderPositions.value = await loadOrderPositions([
    { day: date, strategies, hasLive: true, hasBacktest: false, updatedAt: '' },
  ])
}

async function handleDateChange(date: string) {
  selectedDate.value = date
  appStore.setDate(date)
  if (route.query.date !== date) {
    void router.replace({ query: { ...route.query, date } })
  }
  // 必须先拿到 manifest，才能知道当天有哪些策略目录
  await strategyStore.fetchRuntimes(date)
  await loadPerformance(date)
}

function handleViewPosition(runtimeName: string, symbol: string) {
  const runtime = strategyStore.runtimes.find(r => r.runtime_name === runtimeName)
  if (runtime) {
    router.push({
      name: 'TokenDetailV2',
      params: {
        strategy: runtime.strategy,
        symbol: symbol,
      },
      query: {
        date: appStore.date,
        source: 'live',
        dir: runtime.dir_name,
      },
    })
  }
}

function handleViewPerformance(strategy: string) {
  const runtime = strategyStore.runtimes.find(r => r.strategy === strategy)
  const strategyKey = runtime?.dir_name ?? strategy
  const isoDate = selectedDate.value.slice(0, 4) + '-' + selectedDate.value.slice(4, 6) + '-' + selectedDate.value.slice(6, 8)
  router.push({
    name: 'PerformanceDetail',
    params: { strategyName: strategyKey },
    query: {
      from: isoDate,
      to: isoDate,
      from_tab: 'strategy',
    },
  })
}

onMounted(async () => {
  // URL 是日期与 Tab 的权威来源；store 仅用于跨 Tab、跨详情页记忆。
  const routeDate = validDate(route.query.date)
  if (routeDate) {
    await handleDateChange(routeDate)
  } else if (appStore.date) {
    await handleDateChange(appStore.date)
  } else {
    // 默认对齐数据最新一天，避免离线数据滞后时打开就是空态
    const latest = await getLatestCatalogDay()
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    const fallback = yesterday.toISOString().slice(0, 10).replace(/-/g, '')
    await handleDateChange(latest?.compact ?? fallback)
  }
})

watch(() => route.query.tab, (tab) => {
  const next = normalizeTab(tab)
  if (next !== activeTab.value) activeTab.value = next
})

watch(() => route.query.date, (date) => {
  const next = validDate(date)
  if (next && next !== selectedDate.value && activeTab.value === 'live') {
    void handleDateChange(next)
  }
})

/**
 * 同步当前 tab 到 URL query.tab，使刷新/返回时能恢复正确 tab。
 * - live：写入 tab=live，兼容旧默认地址的显式表达
 * - 其余：写入 query.tab
 *
 * 切回「每日收益」时顺带对齐日期：「每日回放」共用 appStore.date，
 * 用户在那边翻过日期后，这边若仍显示旧日期会造成两个 tab 数据口径不一致。
 */
watch(activeTab, async (tab) => {
  const query = { ...route.query, tab }
  await router.replace({ query })

  if (tab === 'live' && appStore.date && appStore.date !== selectedDate.value) {
    await handleDateChange(appStore.date)
  }
})

// 回放在子组件中改日期时同步到 URL；不重建子组件，保留其筛选与分页。
watch(() => appStore.date, (date) => {
  if (validDate(date) && route.query.date !== date) {
    void router.replace({ query: { ...route.query, date } })
  }
})

watch(() => refreshBus.manualVersion, (value, previous) => {
  if (value === previous) return
  dataRepository.clearCache()
  if (activeTab.value === 'live' && selectedDate.value) {
    void handleDateChange(selectedDate.value)
  }
})
watch(() => refreshBus.strategyVersion, (value, previous) => {
  if (value !== previous && activeTab.value === 'live' && selectedDate.value) {
    void handleDateChange(selectedDate.value)
  }
})

useAutoRefresh(
  'strategy',
  () => dataRepository.getCatalogProbe(true),
  async () => {
    dataRepository.clearCache()
    notifyDomainChange('strategy')
  },
)
</script>

<style scoped lang="scss">
.strategy-overview {
  width: 100%;
  max-width: 1400px;
  margin: 0 auto;
  padding: 20px;
  box-sizing: border-box;
}

.header {
  background: white;
  padding: 20px 30px;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  margin-bottom: 20px;
  display: flex;
  justify-content: space-between;
  align-items: center;

  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 700;
    color: #1a1a1a;
    letter-spacing: 1px;
  }
}

.mode-tabs {
  background: white;
  padding: 0 20px;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  margin-bottom: 20px;
}

.loading {
  text-align: center;
  padding: 40px;
  font-size: 16px;
  color: #6b7280;
}
</style>
