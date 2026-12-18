import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ZkfinDashboard from './ZkfinDashboard.vue'
import { datasourceConfig } from '@/data/config'
import { useAppStore } from '@/stores/app'
import { requestManualRefresh } from '@/services/refreshBus'
import { useAutoRefresh } from '@/services/autoRefresh'

const repository = vi.hoisted(() => ({
  getCatalog: vi.fn(),
  getDailySummaries: vi.fn(),
  getDayBundle: vi.fn(),
  getPortfolios: vi.fn(),
  getCatalogProbe: vi.fn(),
  clearCache: vi.fn(),
}))

vi.mock('@/data/repository/zkfinRepository', () => ({
  zkfinRepository: repository,
}))
vi.mock('@/services/autoRefresh', () => ({
  useAutoRefresh: vi.fn(),
}))

const wrappers: VueWrapper[] = []

async function mountPage(path = '/zkfin?date=20261218', pinia = createPinia()) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/zkfin', name: 'Zkfin', component: { template: '<div />' } }],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(ZkfinDashboard, {
    global: {
      plugins: [router, pinia],
      stubs: { DateStepper: true, AssetOverview: true, AnalysisRiskPortfolio: true },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  await flushPromises()
  return { wrapper, router }
}

describe('ZkfinDashboard 刷新与日期', () => {
  beforeEach(() => {
    repository.getCatalog.mockResolvedValue([{ day: '20261218' }])
    repository.getDailySummaries.mockResolvedValue([])
    repository.getDayBundle.mockResolvedValue({
      summary: null, analysis: null, risks: [], portfolios: [], debts: [], errors: {},
    })
    repository.getPortfolios.mockResolvedValue([])
  })

  afterEach(() => {
    wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
    datasourceConfig.features.zkfin = true
    vi.clearAllMocks()
  })

  it('手动刷新同时重拉 catalog/daily 与当日 bundle，并保留日期', async () => {
    const { router } = await mountPage()
    expect(repository.getDailySummaries).toHaveBeenCalledTimes(1)
    expect(repository.getDayBundle).toHaveBeenCalledWith('20261218')

    requestManualRefresh()
    await flushPromises()
    await flushPromises()

    expect(repository.getCatalog).toHaveBeenCalledTimes(2)
    expect(repository.getDailySummaries).toHaveBeenCalledTimes(2)
    expect(repository.getDayBundle).toHaveBeenCalledTimes(2)
    expect(router.currentRoute.value.query.date).toBe('20261218')
  })

  it('无 URL date 时回退 appStore.date，显式 URL 优先', async () => {
    const pinia = createPinia()
    useAppStore(pinia).setDate('20261217')
    const { router } = await mountPage('/zkfin', pinia)
    expect(repository.getDayBundle).toHaveBeenCalledWith('20261217')
    expect(router.currentRoute.value.query.date).toBe('20261217')
  })

  it('features.zkfin=false 不请求基础数据，也不启动自动刷新', async () => {
    datasourceConfig.features.zkfin = false
    await mountPage()
    expect(repository.getCatalog).not.toHaveBeenCalled()
    expect(repository.getDailySummaries).not.toHaveBeenCalled()
    expect(vi.mocked(useAutoRefresh).mock.calls.at(-1)?.[3]).toBe(false)
  })
})
