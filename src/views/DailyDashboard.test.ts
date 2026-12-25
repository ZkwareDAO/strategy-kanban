import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import DailyDashboard from './DailyDashboard.vue'
import { datasourceConfig } from '@/data/config'
import { dataRepository } from '@/data'
import { zkfinRepository } from '@/data/repository/zkfinRepository'
import { zkfin2027Repository } from '@/data/repository/zkfin2027Repository'
import { parseZkfin2027Report } from '@/data/adapters/zkfin2027'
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
      { path: '/zkfin2027', name: 'Zkfin2027', component: { template: '<div />' } },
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
    vi.spyOn(zkfin2027Repository, 'getIndex').mockResolvedValue({
      value: { dates: ['2026-12-23', '2026-12-24', '2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    vi.spyOn(zkfin2027Repository, 'getReport').mockImplementation(async (date: string) => {
      const previous = date === '2026-12-24'
      return {
        value: parseZkfin2027Report({
          header: { date, data_timepoint: '0941' },
          totals: {
            total_assets_u: previous ? '1039658.28' : '1032462.93',
            total_liabilities_u: previous ? '282561.41' : '281270.41',
            net_assets_u: previous ? '757096.87' : '751192.52',
            liabilities_pending: false,
            unpriced: [{ token: 'unknown-token', quantity: '1' }],
          },
        }),
        status: 'ok',
      }
    })
  })

  afterEach(() => {
    wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
    vi.restoreAllMocks()
    vi.useRealTimers()
    datasourceConfig.data.zkfinSource = originalSource
    datasourceConfig.features.zkfin = originalFeature
  })

  it('?date=20261218 仅「当日 zkfin」与 zkfin2027 可见，其余卡不在 DOM，双卡两列', async () => {
    const { wrapper } = await mountPage('/?date=20261218')
    expect(wrapper.find('.whole-empty').exists()).toBe(false)
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(2)
    expect(wrapper.findAll('.card-empty')).toHaveLength(0)
    expect(wrapper.text()).toContain('1,245,841.01')
    expect(wrapper.text()).toContain('825,832.23')
    expect(wrapper.text()).toContain('1,032,462.93')
    expect(wrapper.findAll('.dashboard-card h2').map((node) => node.text())).toEqual(['当日 zkfin', 'zkfin2027'])
    expect(wrapper.findAll('.card-link').map((node) => node.text())).toEqual(['查看 zkfin 看板 →', '查看 zkfin2027 页 →'])
    expect(wrapper.text()).not.toContain('策略每日收益')
    expect(wrapper.text()).not.toContain('每日回放')
    expect(wrapper.text()).not.toContain('单日策略发现')
    expect(wrapper.text()).not.toMatch(/[A-D]\s*·/)
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--one')
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--odd')
    expect(wrapper.text()).toContain('所选 2026-12-18 无数据，当前显示最新日期 2026-12-25')
  })

  it('?date=20261215 仅「当日 zkfin」与 zkfin2027 可见，标题无 D 序号', async () => {
    const { wrapper } = await mountPage('/?date=20261215')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(2)
    expect(wrapper.findAll('.dashboard-card h2').map((node) => node.text())).toEqual(['当日 zkfin', 'zkfin2027'])
    expect(wrapper.text()).toContain('1,225,716.83')
    expect(wrapper.text()).not.toContain('D ·')
    expect(wrapper.text()).not.toMatch(/[A-D]\s*·/)
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--one')
  })

  it('?date=20261214 四卡为纯标题、单日策略发现整卡隐藏，两列铺满', async () => {
    const { wrapper } = await mountPage('/?date=20261214')
    const cards = wrapper.findAll('.dashboard-card')
    expect(cards).toHaveLength(4)
    expect(wrapper.findAll('.dashboard-card h2').map((node) => node.text())).toEqual([
      '策略每日收益',
      '每日回放',
      '当日 zkfin',
      'zkfin2027',
    ])
    expect(wrapper.findAll('.card-link').map((node) => node.text())).toEqual([
      '查看每日收益 →',
      '查看每日回放 →',
      '查看 zkfin 看板 →',
      '查看 zkfin2027 页 →',
    ])
    expect(wrapper.text()).not.toContain('单日策略发现')
    expect(wrapper.text()).not.toMatch(/[A-D]\s*·/)
    expect(wrapper.text()).toContain('1,283,454.82')
    expect(wrapper.findAll('.card-empty')).toHaveLength(0)
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--odd')
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--one')
  })

  it('五卡全部有数据时渲染 5 卡且末卡跨列铺满', async () => {
    vi.spyOn(dataRepository, 'getDiscoveryRunsStrict').mockResolvedValue([
      replayRun({ source: 'discovery', strategy: 'D1' }),
    ])
    const { wrapper } = await mountPage('/?date=20261214')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(5)
    expect(wrapper.findAll('.dashboard-card h2').map((node) => node.text())).toEqual([
      '策略每日收益',
      '每日回放',
      '单日策略发现',
      '当日 zkfin',
      'zkfin2027',
    ])
    expect(wrapper.find('.card-grid').classes()).toContain('card-grid--odd')
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--one')
  })

  it('?date=20261221 不展示 12-18 资产，整页空态且仅剩 zkfin2027 回退卡', async () => {
    const { wrapper } = await mountPage('/?date=20261221')
    expect(wrapper.find('.whole-empty').exists()).toBe(true)
    expect(wrapper.text()).toContain('该日暂无数据')
    expect(wrapper.find('.latest-hint').text()).toContain('2026-12-18')
    expect(wrapper.text()).not.toContain('1,245,841')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(1)
    expect(wrapper.findAll('.dashboard-card h2').map((node) => node.text())).toEqual(['zkfin2027'])
    expect(wrapper.find('.card-grid').classes()).toContain('card-grid--one')
    expect(wrapper.text()).toContain('所选 2026-12-21 无数据，当前显示最新日期 2026-12-25')
  })

  it('无 query 默认取最新可用日 20261218（今天无数据），可见两张卡', async () => {
    const { wrapper, router } = await mountPage('/')
    expect(router.currentRoute.value.query.date).toBe('20261218')
    expect(wrapper.text()).toContain('1,245,841.01')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(2)
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--one')
  })

  it('无 query 且今天有数据时默认今天', async () => {
    vi.spyOn(zkfinRepository, 'getLatestAvailableDataDay').mockResolvedValue('20261221')
    vi.spyOn(zkfinRepository, 'getAssetForDataDate').mockImplementation(async (day: string) =>
      day === '20261221' ? asset({ date: '2026-12-21', sourceDay: '20261221' }) : null)
    const { wrapper, router } = await mountPage('/')
    expect(router.currentRoute.value.query.date).toBe('20261221')
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(2)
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
    expect(wrapper.findAll('.dashboard-card')).toHaveLength(2)
    expect(wrapper.find('.card-grid').classes()).not.toContain('card-grid--one')
  })

  it('?date=20261225 首页 zkfin2027 卡片展示当日数据并可点击进入 /zkfin2027', async () => {
    const { wrapper, router } = await mountPage('/?date=20261225')
    expect(zkfin2027Repository.getReport).toHaveBeenCalledWith('2026-12-25')
    const card = wrapper.findAll('.dashboard-card').find((node) => node.find('h2').text() === 'zkfin2027')
    expect(card).toBeTruthy()
    expect(card!.text()).toContain('数据日期：2026-12-25')
    expect(card!.text()).toContain('数据时点：0941')
    expect(card!.text()).toContain('1,032,462.93')
    expect(card!.text()).toContain('281,270.41')
    expect(card!.text()).toContain('751,192.52')
    expect(card!.text()).toContain('-5,904.35')
    expect(card!.text()).toContain('-0.78%')
    expect(card!.text()).toContain('未定价代币')
    expect(card!.find('.trend-block').attributes('data-point-count')).toBe('3')
    expect(card!.text()).not.toContain('无数据，当前显示最新日期')
    const link = card!.find('a[href="/zkfin2027"]')
    expect(link.exists()).toBe(true)
    expect(link.text()).toContain('查看 zkfin2027')
    await link.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/zkfin2027')
  })
})
