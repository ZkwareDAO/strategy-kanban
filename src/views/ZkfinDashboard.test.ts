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
  getSelectedDayProbe: vi.fn(),
  getAssetReport: vi.fn(),
  getAssetRange: vi.fn(),
  getYtdBase: vi.fn(),
  clearCache: vi.fn(),
}))

vi.mock('@/data/repository/zkfinRepository', () => ({
  zkfinRepository: repository,
}))
vi.mock('@/services/autoRefresh', () => ({
  useAutoRefresh: vi.fn(),
}))

const wrappers: VueWrapper[] = []
const originalSource = datasourceConfig.data.zkfinSource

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
    datasourceConfig.data.zkfinSource = 'normalized'
    repository.getCatalog.mockResolvedValue([{ day: '20261218' }])
    repository.getDailySummaries.mockResolvedValue([])
    repository.getDayBundle.mockResolvedValue({
      summary: null, analysis: null, risks: [], portfolios: [], debts: [], errors: {},
    })
    repository.getPortfolios.mockResolvedValue([])
    repository.getSelectedDayProbe.mockResolvedValue({ text: 'probe', status: 'ok' })
    repository.getAssetReport.mockResolvedValue(null)
    repository.getAssetRange.mockResolvedValue([])
    repository.getYtdBase.mockResolvedValue(null)
  })

  afterEach(() => {
    wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
    datasourceConfig.features.zkfin = true
    datasourceConfig.data.zkfinSource = originalSource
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

  it('legacy 源按显式日期读取 asset-report 与区间，不请求 catalog/daily_summary', async () => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    repository.getAssetReport.mockResolvedValue({
      date: '2026-12-17',
      totalAssets: 1200,
      netAssets: 800,
      totalDebts: 400,
      totalAssetsChange: null,
      totalAssetsChangePct: null,
      netAssetsChange: null,
      netAssetsChangePct: null,
      totalDebtsChange: null,
      totalDebtsChangePct: null,
      btcValue: 300,
      ethValue: null,
      filValue: null,
      usdtValue: null,
      fiatValue: null,
      otherValue: null,
      chaserChange: null,
      optionsChange: null,
      riskCount: null,
      analysisTriggered: false,
      updatedAt: '',
    })
    repository.getAssetRange.mockResolvedValue([])
    repository.getDayBundle.mockResolvedValue({
      asset: null, summary: null, analysis: null, risks: [], portfolios: [], debts: [], errors: {},
    })
    const { wrapper } = await mountPage('/zkfin?date=20261217')

    expect(repository.getCatalog).not.toHaveBeenCalled()
    expect(repository.getDailySummaries).not.toHaveBeenCalled()
    expect(repository.getDayBundle).toHaveBeenCalledWith('20261217')
    expect(repository.getAssetRange).toHaveBeenCalledWith('20261217', 30)
    expect(repository.getYtdBase).toHaveBeenCalledWith('20261217')
    expect(wrapper.text()).not.toContain('最新数据')

    const probe = vi.mocked(useAutoRefresh).mock.calls.at(-1)?.[1]
    await probe?.(undefined)
    expect(repository.getSelectedDayProbe).toHaveBeenCalledWith('20261217', true, undefined)
    expect(repository.getCatalogProbe).not.toHaveBeenCalled()
  })

  it('legacy 源无当日文件时展示明确空态且不提示 catalog', async () => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    const { wrapper } = await mountPage('/zkfin?date=20261216')

    expect(repository.getCatalog).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('该日暂无 zkfin 数据')
    expect(wrapper.text()).toContain('真实源不做最新日索引')
    expect(wrapper.text()).not.toContain('catalog.csv')
  })
})
