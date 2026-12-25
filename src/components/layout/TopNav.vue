<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '@/stores/app'
import { datasourceConfig } from '@/data/config'
import { refreshBus, requestManualRefresh, type RefreshDomain } from '@/services/refreshBus'

const route = useRoute()
const appStore = useAppStore()

const navItems = [
  { label: '首页', to: '/', key: 'home' },
  { label: '策略看板', to: '/strategy', key: 'strategy' },
  ...(datasourceConfig.features.zkfin
    ? [{ label: 'zkfin', to: '/zkfin', key: 'zkfin' }]
    : []),
  { label: 'zkfin2027', to: '/zkfin2027', key: 'zkfin2027' },
]

const currentDate = computed(() => {
  // 新版页面自带日期下拉，不显示全局日期，避免与新页所选日期混淆
  if (route.name === 'Zkfin2027') return ''
  const queryDate = route.query.date
  const compact = typeof queryDate === 'string' && /^\d{8}$/.test(queryDate)
    ? queryDate
    : appStore.date
  return /^\d{8}$/.test(compact)
    ? `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`
    : ''
})

const isMainDashboard = computed(() =>
  ['Home', 'Strategy', 'Zkfin'].includes(String(route.name)),
)

const refreshDomain = computed<RefreshDomain>(() => {
  if (route.name === 'Zkfin') return 'zkfin'
  if (route.name === 'Home') return 'home'
  return 'strategy'
})

const autoRefreshText = computed(() => {
  const status = refreshBus.autoStatus[refreshDomain.value]
  if (status === 'unavailable') return '自动刷新不可用（需日期索引）'
  if (status === 'paused') return '后台已暂停'
  if (status === 'off') return '自动刷新已关'
  const seconds = Math.round(datasourceConfig.refresh.intervalMs / 1000)
  if (datasourceConfig.data.zkfinSource === 'legacy-markdown' && refreshDomain.value !== 'strategy') {
    return `${seconds} 秒所选日期比对（无日期索引）`
  }
  return `${seconds} 秒自动探测（待拍板）`
})

const lastProbeText = computed(() => {
  const value = refreshBus.lastProbeAt[refreshDomain.value]
  return value ? `最近探测：${new Date(value).toLocaleTimeString('zh-CN')}` : '尚未探测'
})

function isActive(key: string): boolean {
  if (key === 'home') return route.name === 'Home'
  if (key === 'strategy') {
    return route.path.startsWith('/strategy') ||
      ['TokenDetail', 'TokenDetailV2', 'BacktestDetail', 'PerformanceDetail', 'BacktestTokenList', 'ReplayTokenList'].includes(String(route.name))
  }
  if (key === 'zkfin') return route.name === 'Zkfin'
  return route.name === 'Zkfin2027'
}
</script>

<template>
  <header class="top-nav">
    <div class="nav-inner">
      <router-link class="brand" to="/" aria-label="返回首页">
        <span class="brand-mark">W10</span>
        <span>交易复盘看板</span>
      </router-link>
      <nav class="nav-links" aria-label="主导航">
        <router-link
          v-for="item in navItems"
          :key="item.key"
          :to="item.to"
          class="nav-link"
          :class="{ active: isActive(item.key) }"
        >
          {{ item.label }}
        </router-link>
      </nav>
      <div class="nav-actions">
        <span v-if="currentDate" class="data-date" title="当前数据日期">{{ currentDate }}</span>
        <span v-if="isMainDashboard" class="auto-refresh-status" :class="refreshBus.autoStatus[refreshDomain]" :title="lastProbeText">
          {{ autoRefreshText }}
        </span>
        <button v-if="isMainDashboard" class="refresh-btn" type="button" title="清除缓存并刷新当前数据" @click="requestManualRefresh">
          刷新
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped lang="scss">
.top-nav {
  position: sticky;
  top: 0;
  z-index: 100;
  background: rgba(255, 255, 255, 0.96);
  border-bottom: 1px solid var(--color-border);
  backdrop-filter: blur(12px);
}

.nav-inner {
  max-width: 1520px;
  height: 64px;
  margin: 0 auto;
  padding: 0 24px;
  display: flex;
  align-items: center;
  gap: 36px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #111827;
  font-weight: 700;
  white-space: nowrap;
}

.brand-mark {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  color: white;
  background: linear-gradient(135deg, #2563eb, #0ea5e9);
  font-size: 12px;
  letter-spacing: 0.4px;
}

.nav-links {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
}

.nav-link {
  padding: 8px 15px;
  border-radius: 9px;
  color: #64748b;
  font-weight: 500;
  transition: color 0.15s, background 0.15s;

  &:hover {
    color: #1d4ed8;
    background: #eff6ff;
  }

  &.active {
    color: #1d4ed8;
    background: #eaf2ff;
    font-weight: 600;
  }
}

.nav-actions {
  display: flex;
  align-items: center;
  gap: 14px;
}

.data-date {
  color: #64748b;
  font-variant-numeric: tabular-nums;
  font-size: 13px;
}

.auto-refresh-status {
  color: #94a3b8;
  font-size: 12px;
  white-space: nowrap;

  &.unavailable { color: #c2410c; }
  &.on { color: #0f766e; }
}

.refresh-btn {
  height: 34px;
  padding: 0 15px;
  border: 1px solid #dbe3ef;
  border-radius: 8px;
  background: white;
  color: #334155;
  cursor: pointer;

  &:hover {
    border-color: #93c5fd;
    color: #2563eb;
    background: #f8fbff;
  }
}

@media (max-width: 1180px) {
  .auto-refresh-status { display: none; }
}

@media (max-width: 760px) {
  .nav-inner {
    gap: 14px;
    padding: 0 12px;
  }
  .brand > span:last-child,
  .data-date {
    display: none;
  }
  .nav-link {
    padding: 7px 10px;
  }
}
</style>
