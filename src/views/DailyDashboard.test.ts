import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import DailyDashboard from './DailyDashboard.vue'
import { datasourceConfig } from '@/data/config'
import { dataRepository } from '@/data'
import { zkfinRepository } from '@/data/repository/zkfinRepository'
import type { ZkfinDailyRow } from '@/models/zkfin'
import type { BacktestRunRow } from '@/models/dataset'

vi.mock('@/services/autoRefresh', () => ({
  useAutoRefresh: vi.fn(() => ({ resetBaseline: vi.fn() })),
}))

function replayRun(overrides: Partial<BacktestRunRow> = {}): BacktestRunRow {
  return {
    strategy: 'S1',
    symbol: 'BTCUSDT',
    source: 'replay',
    isLatest: true,
    signalsProcessed: 2,
    roe: 0.1,
    batchId: 'b1',
    runId: 'r1',
    runStamp: '20261214T010101',
    runDay: '20261214',
    day: '20261214',
    startDate: '20261201',
    endDate: '20261214',
    completedAt: '2026-12-14T01:02:03Z',
    ...overrides,
  } as BacktestRunRow
}

function asset(overrides: Partial<ZkfinDailyRow> = {}): ZkfinDailyRow {
  return {
    date: '2026-12-18',
    sourceDay: '20261219',
    totalAssets: 1245841.01,
    netAssets: 825832.23,
    totalDebts: 420008.79,
    totalAssetsChange: null,
    totalAssetsChangePct: null,
    netAssetsChange: null,
    netAssetsChangePct: null,
    totalDebtsChange: null,
    totalDebtsChangePct: null,
    btcValue: null,
    ethValue: null,
    filValue: null,
    usdtValue: null,
    fiatValue: null,
    otherValue: null,
    chaserChange: null,
    optionsChange: null,
    riskCount: 0,
    analysisTriggered: false,
    updatedAt: '',
    ...overrides,
  }
}

const wrappers: VueWrapper[] = []
const originalSource = datasourceConfig.data.zkfinSource
const originalFeature = datasourceConfig.features.zkfin

async function mountPage(path = '/?date=20261218') {
  const pinia = createPinia()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'Home', component: { template: '<div />' } },
      { path: '/strategy', name: 'Strategy', component: { template: '<div />' } },
      { path: '/zkfin', name: 'Zkfin', component: { template: '<div />' } },
      { path: '/strategy/:strategyName', name: 'PerformanceDetail', component: { template: '<div />' } },
      { path: '/replay/:strategy/:symbol', name: 'ReplayTokenList', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(DailyDashboard, {
    global: {
      plugins: [router, pinia],
      stubs: { DateStepper: true, EChartPanel: true },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  await flushPromises()
  return { wrapper, router }
}

describe('DailyDashboard 首页最新日期与无数据卡隐藏', () => {
  beforeEach(() => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    datasourceConfig.features.zkfin = true
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'))
    vi.spyOn(dataRepository, 'getCatalog').mockResolvedValue([
      { day: '20261214', hasLive: true, hasBacktest: true, updatedAt: '' } as never,
    ])
    vi.spyOn(dataRepository, 'getDayManifestStrict').mockImplementation(async (day: string) =>
      (day === '20261214' ? [{ strategy: 'S1', hasLive: true } as never] : []))
    vi.spyOn(dataRepository, 'getLivePositionsStrict').mockResolvedValue([])
    vi.spyOn(dataRepository, 'getDayRunsStrict').mockImplementation(async (day, options) =>
      (day === '20261214' && options?.source === 'replay' ? [replayRun()] : []))
    vi.spyOn(dataRepository, 'getDiscoveryRunsStrict').mockResolvedValue([])
    vi.spyOn(zkfinRepository, 'getLatestAvailableDataDay').mockResolvedValue('20261218')
    vi.spyOn(zkfinRepository, 'getAssetForDataDate').mockImplementation(async (day: string) => {
      if (day === '20261218') return asset()
      if (day === '20261214') {
        return asset({
          date: '2026-12-14',
          sourceDay: '20261214',
          totalAssets: 1283454.82,
          netAssets: 860156.26,
          totalDebts: 423298.56,
        })
      }
      if (day === '20261215') {
        return asset({
          date: '2026-12-15',
          sourceDay: '20261215',
          totalAssets: 1225716.83,
          netAssets: 820704.54,
          totalDebts: 405012.28,
        })
      }
      return null
    })
    vi.spyOn(zkfinRepository, 'getAssetRange').mockResolvedValue([])
    vi.spyOn(zkfinRepository, 'getRiskWarnings').mockResolvedValue([])
    vi.spyOn(zkfinRepository, 'getPortfolios').mockResolvedValue([])
  })

  afterEach(() => {
    wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
    vi.restoreAllMocks()
    vi.useRealTimers()
    datasourceConfig.data.zkfinSource = originalSource
    datasourceConfig.features.zkfin = originalFeature
  })

  it('?date=20261218 仅「当日 zkfin」可见，其余卡不在 DOM，单卡单列铺满', async () => {
    const { wrapper } = await mountPage('/?date=20261218')
    expect(wrapper.find('.whole-empty').exists()).toBe(false)
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(1)
    expect(wrapper.findAll('.card-empty')).toHaveLength(0)
    expect(wrapper.text()).toContain('1,245,841.01')
    expect(wrapper.text()).toContain('825,832.23')
    expect(wrapper.findAll('.dashboard-card h2').map((node) => node.text())).toEqual(['当日 zkfin'])
    expect(wrapper.findAll('.card-link').map((node) => node.text())).toEqual(['查看 zkfin 看板 →'])
    expect(wrapper.text()).not.toContain('策略每日收益')
    expect(wrapper.text()).not.toContain('每日回放')
    expect(wrapper.text()).not.toContain('单日策略发现')
    expect(wrapper.text()).not.toMatch(/[A-D]\s*·/)
    expect(wrapper.find('.card-grid').classes()).toContain('card-grid--one')
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--odd')
  })

  it('?date=20261215 仅「当日 zkfin」可见，标题无 D 序号', async () => {
    const { wrapper } = await mountPage('/?date=20261215')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(1)
    expect(wrapper.findAll('.dashboard-card h2').map((node) => node.text())).toEqual(['当日 zkfin'])
    expect(wrapper.text()).toContain('1,225,716.83')
    expect(wrapper.text()).not.toContain('D ·')
    expect(wrapper.text()).not.toMatch(/[A-D]\s*·/)
    expect(wrapper.find('.card-grid').classes()).toContain('card-grid--one')
  })

  it('?date=20261214 三卡为纯标题、单日策略发现整卡隐藏，两列末卡跨列', async () => {
    const { wrapper } = await mountPage('/?date=20261214')
    const cards = wrapper.findAll('.dashboard-card')
    expect(cards).toHaveLength(3)
    expect(wrapper.findAll('.dashboard-card h2').map((node) => node.text())).toEqual([
      '策略每日收益',
      '每日回放',
      '当日 zkfin',
    ])
    expect(wrapper.findAll('.card-link').map((node) => node.text())).toEqual([
      '查看每日收益 →',
      '查看每日回放 →',
      '查看 zkfin 看板 →',
    ])
    expect(wrapper.text()).not.toContain('单日策略发现')
    expect(wrapper.text()).not.toMatch(/[A-D]\s*·/)
    expect(wrapper.text()).toContain('1,283,454.82')
    expect(wrapper.findAll('.card-empty')).toHaveLength(0)
    expect(wrapper.find('.card-grid').classes()).toContain('card-grid--odd')
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--one')
  })

  it('?date=20261221 不展示 12-18 资产，整页空态且卡片区不渲染', async () => {
    const { wrapper } = await mountPage('/?date=20261221')
    expect(wrapper.find('.whole-empty').exists()).toBe(true)
    expect(wrapper.text()).toContain('该日暂无数据')
    expect(wrapper.find('.latest-hint').text()).toContain('2026-12-18')
    expect(wrapper.text()).not.toContain('1,245,841')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(0)
    expect(wrapper.find('.card-grid').exists()).toBe(false)
  })

  it('无 query 默认取最新可用日 20261218（今天无数据），仅「当日 zkfin」单列', async () => {
    const { wrapper, router } = await mountPage('/')
    expect(router.currentRoute.value.query.date).toBe('20261218')
    expect(wrapper.text()).toContain('1,245,841.01')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(1)
    expect(wrapper.find('.card-grid').classes()).toContain('card-grid--one')
  })

  it('无 query 且今天有数据时默认今天', async () => {
    vi.spyOn(zkfinRepository, 'getLatestAvailableDataDay').mockResolvedValue('20261221')
    vi.spyOn(zkfinRepository, 'getAssetForDataDate').mockImplementation(async (day: string) =>
      day === '20261221' ? asset({ date: '2026-12-21', sourceDay: '20261221' }) : null)
    const { wrapper, router } = await mountPage('/')
    expect(router.currentRoute.value.query.date).toBe('20261221')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(1)
  })

  it('legacy 显示「最新数据」按钮，点击切到 20261218 并展示 zkfin', async () => {
    const { wrapper, router } = await mountPage('/?date=20261221')
    const button = wrapper.get('.latest-btn')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')
    await flushPromises()
    await flushPromises()
    expect(router.currentRoute.value.query.date).toBe('20261218')
    expect(wrapper.text()).toContain('1,245,841.01')
    expect(wrapper.find('.whole-empty').exists()).toBe(false)
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(1)
    expect(wrapper.find('.card-grid').classes()).toContain('card-grid--one')
  })
})
