import { reactive } from 'vue'
import type { AutoRefreshStatus } from './autoRefresh'

export type RefreshDomain = 'strategy' | 'zkfin' | 'home'

/** 手动刷新由顶栏触发；各页面只重载数据，不重建组件，避免丢失筛选和分页 */
export const refreshBus = reactive({
  manualVersion: 0,
  strategyVersion: 0,
  zkfinVersion: 0,
  homeVersion: 0,
  autoStatus: {
    strategy: 'off' as AutoRefreshStatus,
    zkfin: 'off' as AutoRefreshStatus,
    home: 'off' as AutoRefreshStatus,
  },
  lastProbeAt: {
    strategy: '',
    zkfin: '',
    home: '',
  },
})

export function requestManualRefresh(): void {
  refreshBus.manualVersion += 1
}

export function notifyDomainChange(domain: 'strategy' | 'zkfin' | 'home'): void {
  refreshBus[`${domain}Version`] += 1
}
