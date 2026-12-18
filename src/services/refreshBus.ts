import { reactive } from 'vue'

/** 手动刷新由顶栏触发；各页面只重载数据，不重建组件，避免丢失筛选和分页 */
export const refreshBus = reactive({
  manualVersion: 0,
  strategyVersion: 0,
  zkfinVersion: 0,
  homeVersion: 0,
})

export function requestManualRefresh(): void {
  refreshBus.manualVersion += 1
}

export function notifyDomainChange(domain: 'strategy' | 'zkfin' | 'home'): void {
  refreshBus[`${domain}Version`] += 1
}
