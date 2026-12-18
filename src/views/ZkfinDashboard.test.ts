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
  useAutoRefresh: vi.fn(() => ({ resetBaseline: vi.fn() })),
}))

const wrappers: VueWrapper[] = []
const originalSource = datasourceConfig.data.zkfinSource

const AssetOverviewStub = {
  name: 'AssetOverview',
  props: [
    'rows', 'current', 'summary', 'currentDate', 'summaryError', 'assetError',
    'seriesError', 'ytdError', 'ytdBase', 'seriesLoading', 'range', 'legacy',
  ],
  emits: ['retry', 'update:range'],
  template: '<div class="asset-overview-stub" />',
}

function assetRow(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  }
}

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
      stubs: {
        DateStepper: true,
        AssetOverview: AssetOverviewStub,
        AnalysisRiskPortfolio: true,
      },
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

  it('legacy 源按显式日期读取 90 日区间与 YTD 基期，不请求 catalog/daily_summary', async () => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    const current = assetRow()
    repository.getDayBundle.mockResolvedValue({
      asset: current, summary: null, analysis: null, risks: [], portfolios: [], debts: [], errors: {},
    })
    repository.getAssetRange.mockResolvedValue([current])
    repository.getYtdBase.mockResolvedValue(assetRow({ date: '2025-12-30' }))
    const { wrapper } = await mountPage('/zkfin?date=20261217')

    expect(repository.getCatalog).not.toHaveBeenCalled()
    expect(repository.getDailySummaries).not.toHaveBeenCalled()
    expect(repository.getDayBundle).toHaveBeenCalledWith('20261217')
    expect(repository.getAssetRange).toHaveBeenCalledWith(
      '20261217', 90, expect.any(AbortSignal),
    )
    expect(repository.getYtdBase).toHaveBeenCalledWith('20261217', expect.any(AbortSignal))
    expect(wrapper.text()).not.toContain('最新数据')
    expect(wrapper.text()).toContain('数据日期：2026-12-17')

    const probe = vi.mocked(useAutoRefresh).mock.calls.at(-1)?.[1]
    await probe?.(undefined)
    expect(repository.getSelectedDayProbe).toHaveBeenCalledWith('20261217', true, undefined)
    expect(repository.getCatalogProbe).not.toHaveBeenCalled()

    // 趋势范围按钮只做本地筛选，不重拉区间序列。
    const overview = wrapper.findComponent({ name: 'AssetOverview' })
    overview.vm.$emit('update:range', 7)
    await flushPromises()
    expect(repository.getAssetRange).toHaveBeenCalledTimes(1)
  })

  it('legacy 区间读取失败时显示错误并保留已成功 YTD 基期，重试同时重拉当日与区间', async () => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    const current = assetRow()
    repository.getDayBundle.mockResolvedValue({
      asset: current, summary: null, analysis: null, risks: [], portfolios: [], debts: [], errors: {},
    })
    repository.getAssetRange
      .mockRejectedValueOnce(new Error('range 500'))
      .mockResolvedValue([current])
    const base = assetRow({ date: '2025-12-30' })
    repository.getYtdBase.mockResolvedValue(base)
    const { wrapper } = await mountPage('/zkfin?date=20261217')

    let overview = wrapper.findComponent({ name: 'AssetOverview' })
    expect(overview.props('seriesError')).toContain('range 500')
    expect(overview.props('ytdError')).toBe('')
    expect(overview.props('ytdBase')).toMatchObject({ date: '2025-12-30' })
    expect(repository.getDayBundle).toHaveBeenCalledTimes(1)
    expect(repository.getAssetRange).toHaveBeenCalledTimes(1)
    expect(repository.getYtdBase).toHaveBeenCalledTimes(1)

    overview.vm.$emit('retry')
    await flushPromises()
    await flushPromises()
    overview = wrapper.findComponent({ name: 'AssetOverview' })
    expect(overview.props('seriesError')).toBe('')
    expect(overview.props('ytdBase')).toMatchObject({ date: '2025-12-30' })
    expect(repository.getDayBundle).toHaveBeenCalledTimes(2)
    expect(repository.getAssetRange).toHaveBeenCalledTimes(2)
    expect(repository.getYtdBase).toHaveBeenCalledTimes(2)
  })

  it('legacy YTD 基期失败时显示独立错误且不清空已成功区间序列', async () => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    const current = assetRow()
    repository.getDayBundle.mockResolvedValue({
      asset: current, summary: null, analysis: null, risks: [], portfolios: [], debts: [], errors: {},
    })
    repository.getAssetRange.mockResolvedValue([current])
    repository.getYtdBase.mockRejectedValue(new Error('ytd 500'))
    const { wrapper } = await mountPage('/zkfin?date=20261217')

    const overview = wrapper.findComponent({ name: 'AssetOverview' })
    expect(overview.props('seriesError')).toBe('')
    expect(overview.props('ytdError')).toContain('ytd 500')
    expect(overview.props('rows')).toHaveLength(1)
  })

  it('legacy 切日期时重置探针指纹基线，避免下一轮触发多余重载', async () => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    const { router } = await mountPage('/zkfin?date=20261217')
    const controller = vi.mocked(useAutoRefresh).mock.results.at(-1)?.value as {
      resetBaseline: ReturnType<typeof vi.fn>
    }
    const before = controller.resetBaseline.mock.calls.length
    await router.push('/zkfin?date=20261216')
    await flushPromises()
    expect(controller.resetBaseline.mock.calls.length).toBeGreaterThan(before)
  })

  it('legacy 快速切日期时 abort 旧区间请求，abort 静默忽略', async () => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    const current = assetRow()
    repository.getDayBundle.mockResolvedValue({
      asset: current, summary: null, analysis: null, risks: [], portfolios: [], debts: [], errors: {},
    })
    let firstSignal: AbortSignal | undefined
    repository.getAssetRange
      .mockImplementationOnce((_day: string, _days: number, signal?: AbortSignal) => {
        firstSignal = signal
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            const error = new Error('Aborted')
            error.name = 'AbortError'
            reject(error)
          }, { once: true })
        })
      })
      .mockResolvedValueOnce([current])
    repository.getYtdBase.mockResolvedValue(null)
    const { wrapper, router } = await mountPage('/zkfin?date=20261217')
    expect(firstSignal).toBeDefined()

    await router.push('/zkfin?date=20261216')
    await flushPromises()
    await flushPromises()

    expect(firstSignal?.aborted).toBe(true)
    const overview = wrapper.findComponent({ name: 'AssetOverview' })
    expect(overview.props('seriesError')).toBe('')
    expect(overview.props('rows')).toHaveLength(1)
    expect(repository.getAssetRange).toHaveBeenCalledTimes(2)
  })

  it('legacy 卸载时 abort 进行中的区间请求', async () => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    repository.getDayBundle.mockResolvedValue({
      asset: assetRow(), summary: null, analysis: null, risks: [], portfolios: [], debts: [], errors: {},
    })
    let captured: AbortSignal | undefined
    repository.getAssetRange.mockImplementationOnce((_day: string, _days: number, signal?: AbortSignal) => {
      captured = signal
      return new Promise(() => {})
    })
    repository.getYtdBase.mockResolvedValue(null)
    const { wrapper } = await mountPage('/zkfin?date=20261217')
    expect(captured).toBeDefined()
    wrapper.unmount()
    wrappers.pop()
    expect(captured?.aborted).toBe(true)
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
