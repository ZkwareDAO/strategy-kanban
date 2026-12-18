import { describe, expect, it, vi } from 'vitest'
import type { OrderPosition } from '@/models/performance'
import type { BacktestRunRow } from '@/models/dataset'
import type { ZkfinDailyRow } from '@/models/zkfin'
import { datasourceConfig } from '@/data/config'
import {
  loadDiscoveryCard,
  loadHomeDashboard,
  loadReplayCard,
  loadStrategyCard,
  loadZkfinCard,
  probeHomeCatalogs,
  type DashboardDependencies,
} from './dailyDashboard'
import { dataRepository } from '@/data'
import { zkfinRepository } from '@/data/repository/zkfinRepository'

function position(overrides: Partial<OrderPosition>): OrderPosition {
  return {
    asset: 'BTCUSDT',
    strategy_name: 'S1',
    pos_type: 2,
    pnl_value: 0,
    deleted: 1,
    leverage: 1,
    trading_mode: 'live',
    ...overrides,
  }
}

function run(overrides: Partial<BacktestRunRow>): BacktestRunRow {
  return {
    strategy: 'R1',
    symbol: 'BTCUSDT',
    source: 'replay',
    isLatest: true,
    signalsProcessed: 2,
    roe: 0.1,
    batchId: 'b1',
    runId: 'r1',
    runStamp: '20261218T010101',
    runDay: '20261218',
    day: '20261218',
    startDate: '20260101',
    endDate: '20261201',
    completedAt: '2026-12-18T01:02:03Z',
    ...overrides,
  } as BacktestRunRow
}

function daily(overrides: Partial<ZkfinDailyRow> = {}): ZkfinDailyRow {
  return {
    date: '2026-12-18',
    totalAssets: 1200000,
    netAssets: 800000,
    totalDebts: 400000,
    totalAssetsChange: null,
    totalAssetsChangePct: null,
    netAssetsChange: -10000,
    netAssetsChangePct: -0.0123,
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
    riskCount: 3,
    analysisTriggered: false,
    updatedAt: '',
    ...overrides,
  }
}

function deps(overrides: Partial<DashboardDependencies> = {}): DashboardDependencies {
  return {
    getManifest: vi.fn(async () => []),
    loadOrders: vi.fn(async () => []),
    getDayRuns: vi.fn(async () => []),
    getDiscoveryRuns: vi.fn(async () => []),
    getZkfinDaily: vi.fn(async () => []),
    getZkfinSummary: vi.fn(async () => null),
    getZkfinAnalysis: vi.fn(async () => null),
    getZkfinRisks: vi.fn(async () => []),
    getStrategyCatalog: vi.fn(async () => []),
    getZkfinCatalog: vi.fn(async () => []),
    ...overrides,
  }
}

describe('首页卡片聚合', () => {
  it('A 卡只把已平仓计入盈亏和胜率，持仓浮盈单列', async () => {
    const dependencies = deps({
      getManifest: async () => [{ strategy: 'S1', hasLive: true } as never],
      loadOrders: async () => [
        position({ pnl_value: 100 }),
        position({ pnl_value: -40 }),
        position({ deleted: 0, pnl_value: 25 }),
      ],
    })
    const card = await loadStrategyCard('20261218', dependencies)

    expect(card.hasData).toBe(true)
    expect(card.data?.strategies).toBe(1)
    expect(card.data?.totalPnl).toBe(60)
    expect(card.data?.closedTrades).toBe(2)
    expect(card.data?.winRate).toBe(0.5)
    expect(card.data?.openPositions).toBe(1)
    expect(card.data?.floatingPnl).toBe(25)
  })

  it('B 卡按现有分组计算平均/最佳 ROE，零信号行仍决定 hasData', async () => {
    const dependencies = deps({
      getDayRuns: async () => [
        run({ roe: 0.1, signalsProcessed: 0 }),
        run({ symbol: 'ETHUSDT', roe: 0.2 }),
      ],
    })
    const card = await loadReplayCard('20261218', dependencies)

    expect(card.hasData).toBe(true)
    expect(card.data?.signals).toBe(2)
    expect(card.data?.symbols).toBe(1)
    expect(card.data?.bestRoe).toBe(0.2)
    expect(card.data?.groups).toHaveLength(1)
  })

  it('B 卡只统计可见分组，隐藏的零信号批次计入 hiddenEmptyCount', async () => {
    const dependencies = deps({
      getDayRuns: async () => [
        run({ batchId: 'b1', runId: 'r1', signalsProcessed: 2, symbol: 'BTCUSDT' }),
        run({ batchId: 'b2', runId: 'r2', signalsProcessed: 0, symbol: 'ETHUSDT' }),
      ],
    })
    const card = await loadReplayCard('20261218', dependencies)
    expect(card.data?.batches).toBe(1)
    expect(card.data?.strategies).toBe(1)
    expect(card.data?.symbols).toBe(1)
    expect(card.data?.emptyStrategies).toBe(1)
  })

  it('每张卡 settle 即回调，不等待慢策略卡', async () => {
    let releaseManifest: (rows: never[]) => void = () => {}
    const getManifest = () => new Promise<never[]>((resolve) => { releaseManifest = resolve })
    const onSettled = vi.fn()
    const pending = loadHomeDashboard('20261218', deps({
      getManifest,
      getDayRuns: async () => [run()],
    }), onSettled)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onSettled).toHaveBeenCalledWith('replay', expect.objectContaining({ status: 'ready' }))
    expect(onSettled).not.toHaveBeenCalledWith('strategy', expect.anything())
    releaseManifest([])
    await pending
  })

  it('C 卡筛选 run_day；全局索引没有当日数据时回退当日 runs', async () => {
    const getDayRuns = vi.fn(async () => [run({ source: 'discovery', roe: 0.3 })])
    const dependencies = deps({ getDayRuns })
    const card = await loadDiscoveryCard('20261218', dependencies)

    expect(card.hasData).toBe(true)
    expect(getDayRuns).toHaveBeenCalled()
    expect(card.data?.bestRoe).toBe(0.3)
  })

  it('D 卡以 daily_summary 当日行判定有无数据，并附风险与迷你趋势', async () => {
    const dependencies = deps({
      getZkfinDaily: async () => [
        daily({ date: '2026-12-17', netAssets: 790000 }),
        daily(),
      ],
    })
    const card = await loadZkfinCard('20261218', dependencies)

    expect(card.hasData).toBe(true)
    expect(card.data?.netAssets).toBe(800000)
    expect(card.data?.riskCount).toBe(3)
    expect(card.data?.trend).toEqual([790000, 800000])
    expect((await loadZkfinCard('20261219', dependencies)).hasData).toBe(false)
  })

  it('features.zkfin=false 时不请求 zkfin 数据', async () => {
    const original = datasourceConfig.features.zkfin
    datasourceConfig.features.zkfin = false
    const getZkfinDaily = vi.fn(async () => [daily()])
    try {
      const card = await loadZkfinCard('20261218', deps({ getZkfinDaily }))
      expect(card.hasData).toBe(false)
      expect(getZkfinDaily).not.toHaveBeenCalled()
    } finally {
      datasourceConfig.features.zkfin = original
    }
  })

  it('首页探针在 zkfin 关闭时不请求 zkfin，并尊重 cacheBust=false', async () => {
    const original = datasourceConfig.features.zkfin
    datasourceConfig.features.zkfin = false
    const strategy = vi.spyOn(dataRepository, 'getCatalogProbe').mockResolvedValue({
      text: 'catalog', status: 'ok',
    })
    const zkfin = vi.spyOn(zkfinRepository, 'getCatalogProbe')
    try {
      await probeHomeCatalogs(false)
      expect(strategy).toHaveBeenCalledWith(false, undefined)
      expect(zkfin).not.toHaveBeenCalled()
    } finally {
      datasourceConfig.features.zkfin = original
      strategy.mockRestore()
      zkfin.mockRestore()
    }
  })

  it('单卡失败只产生自己的 error，不影响其他卡', async () => {
    const dependencies = deps({
      getManifest: async () => { throw new Error('manifest down') },
      getDayRuns: async () => [run()],
    })
    const cards = await loadHomeDashboard('20261218', dependencies)

    expect(cards.strategy.status).toBe('error')
    expect(cards.replay.status).toBe('ready')
    expect(cards.replay.hasData).toBe(true)
    expect(cards.discovery.status).toBe('ready')
    expect(cards.zkfin.status).toBe('ready')
  })
})
