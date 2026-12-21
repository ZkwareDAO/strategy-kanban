import { describe, expect, it, vi } from 'vitest'
import type { OrderPosition } from '@/models/performance'
import type { BacktestRunRow } from '@/models/dataset'
import type { ZkfinDailyRow } from '@/models/zkfin'
import { datasourceConfig } from '@/data/config'
import {
  getLatestHomeDay,
  loadDiscoveryCard,
  loadHomeDashboard,
  loadReplayCard,
  loadStrategyCard,
  loadZkfinCard,
  probeHomeCatalogs,
  resolveHomeDefaultDate,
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
    const original = datasourceConfig.data.zkfinSource
    datasourceConfig.data.zkfinSource = 'normalized'
    try {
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
    } finally {
      datasourceConfig.data.zkfinSource = original
    }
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

  it('首页探针 legacy 只比对所选日期文件，未定日期不回退 catalog', async () => {
    const original = datasourceConfig.data.zkfinSource
    const originalFeature = datasourceConfig.features.zkfin
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    datasourceConfig.features.zkfin = true
    const strategy = vi.spyOn(dataRepository, 'getCatalogProbe').mockResolvedValue({
      text: 'strategy-catalog', status: 'ok',
    })
    const catalog = vi.spyOn(zkfinRepository, 'getCatalogProbe')
    const selected = vi.spyOn(zkfinRepository, 'getSelectedDayProbe').mockResolvedValue({
      text: 'day-files', status: 'ok',
    })
    try {
      await expect(probeHomeCatalogs(false)).resolves.toEqual({
        text: 'pending-selected-date', status: 'ok',
      })
      expect(strategy).not.toHaveBeenCalled()
      expect(catalog).not.toHaveBeenCalled()
      expect(selected).not.toHaveBeenCalled()

      const result = await probeHomeCatalogs(true, undefined, '20261217')
      expect(result.status).toBe('ok')
      expect(result.text).toContain('day-files')
      expect(selected).toHaveBeenCalledWith('20261217', true, undefined)
      expect(catalog).not.toHaveBeenCalled()
    } finally {
      datasourceConfig.data.zkfinSource = original
      datasourceConfig.features.zkfin = originalFeature
      strategy.mockRestore()
      catalog.mockRestore()
      selected.mockRestore()
    }
  })

  it('legacy D 卡以 asset-report 核心值判定有数据，无历史时变动为 —', async () => {
    const original = datasourceConfig.data.zkfinSource
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    try {
      const asset = daily({ date: '2026-12-17', netAssetsChange: null, netAssetsChangePct: null })
      const getZkfinRange = vi.fn(async () => [asset])
      const card = await loadZkfinCard('20261217', deps({
        getZkfinAsset: async () => asset,
        getZkfinRange,
      }))
      expect(card.hasData).toBe(true)
      expect(card.data?.netAssets).toBe(800000)
      expect(card.data?.netAssetsChange).toBeNull()
      expect(card.data?.trend).toEqual([800000])
      expect(getZkfinRange).toHaveBeenCalledWith('20261217', 30)
      const missing = await loadZkfinCard('20261216', deps({
        getZkfinAsset: async () => null,
      }))
      expect(missing.hasData).toBe(false)
      const emptyRow = await loadZkfinCard('20261215', deps({
        getZkfinAsset: async () => daily({ totalAssets: null, netAssets: null, totalDebts: null }),
      }))
      expect(emptyRow.hasData).toBe(false)
    } finally {
      datasourceConfig.data.zkfinSource = original
    }
  })

  it('legacy D 卡日变动取区间内上一可用点，组合异动由两期 product-positions 计算', async () => {
    const original = datasourceConfig.data.zkfinSource
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    try {
      const previous = daily({
        date: '2026-12-16',
        sourceDay: '20261217',
        totalAssets: 1100000,
        netAssets: 700000,
        totalDebts: 400000,
        netAssetsChange: 0,
        netAssetsChangePct: null,
      })
      const current = daily({
        date: '2026-12-18',
        sourceDay: '20261218',
        totalAssets: 1200000,
        netAssets: 800000,
        totalDebts: 400000,
        netAssetsChange: 100000,
        netAssetsChangePct: 0.142857,
      })
      const portfoliosByDay: Record<string, Array<{
        date: string; portfolio: string; parentPortfolio: string; currency: string
        balance: number | null; valueOfUsdt: number | null; price: number | null; shares: number | null
      }>> = {
        20261218: [
          { date: '2026-12-17', portfolio: 'P_UP', parentPortfolio: '', currency: 'USDT', balance: 1, valueOfUsdt: 1200, price: 1, shares: null },
          { date: '2026-12-17', portfolio: 'P_DOWN', parentPortfolio: '', currency: 'USDT', balance: 1, valueOfUsdt: 900, price: 1, shares: null },
          { date: '2026-12-17', portfolio: 'P_FLAT', parentPortfolio: '', currency: 'USDT', balance: 1, valueOfUsdt: 500, price: 1, shares: null },
        ],
        20261217: [
          { date: '2026-12-16', portfolio: 'P_UP', parentPortfolio: '', currency: 'USDT', balance: 1, valueOfUsdt: 1000, price: 1, shares: null },
          { date: '2026-12-16', portfolio: 'P_DOWN', parentPortfolio: '', currency: 'USDT', balance: 1, valueOfUsdt: 1000, price: 1, shares: null },
          { date: '2026-12-16', portfolio: 'P_FLAT', parentPortfolio: '', currency: 'USDT', balance: 1, valueOfUsdt: 500, price: 1, shares: null },
        ],
      }
      const getZkfinPortfolios = vi.fn(async (day: string) => portfoliosByDay[day] ?? [])
      // getAssetReport 返回原始 asset 行（无日变动），由区间点补齐。
      const rawAsset = daily({
        date: '2026-12-18',
        sourceDay: '20261218',
        totalAssets: 1200000,
        netAssets: 800000,
        totalDebts: 400000,
        netAssetsChange: null,
        netAssetsChangePct: null,
      })
      const card = await loadZkfinCard('20261218', deps({
        getZkfinAsset: async () => rawAsset,
        getZkfinRange: async () => [previous, current],
        getZkfinPortfolios,
      }))

      expect(card.data?.netAssetsChange).toBe(100000)
      expect(card.data?.netAssetsChangePct).toBe(0.142857)
      expect(card.data?.trend).toEqual([700000, 800000])
      // 上一期持仓按 series 点的来源目录日读取，不用业务日期回推目录日。
      expect(getZkfinPortfolios).toHaveBeenCalledWith('20261218')
      expect(getZkfinPortfolios).toHaveBeenCalledWith('20261217')
      expect(card.data?.movers.map((mover) => mover.portfolio)).toEqual(['P_UP', 'P_DOWN'])
      expect(card.data?.movers[0]).toMatchObject({
        portfolio: 'P_UP', valueUsdt: 1200, change1dUsdt: 200, change1dPct: 0.2,
      })
    } finally {
      datasourceConfig.data.zkfinSource = original
    }
  })

  it('legacy D 卡风险读取失败时风险数显示 — 并记录错误，不伪装成 0 条', async () => {
    const original = datasourceConfig.data.zkfinSource
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    try {
      const asset = daily({ date: '2026-12-17', riskCount: null })
      const card = await loadZkfinCard('20261217', deps({
        getZkfinAsset: async () => asset,
        getZkfinRange: async () => [asset],
        getZkfinRisks: async () => { throw new Error('risk down') },
      }))
      expect(card.hasData).toBe(true)
      expect(card.data?.riskCount).toBeNull()
      expect(card.data?.risksError).toContain('risk down')
    } finally {
      datasourceConfig.data.zkfinSource = original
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

describe('legacy 数据日期口径与首页最新可用日', () => {
  it('resolveHomeDefaultDate：有 query 用 query，否则今天有数据优先今天，再最新可用日，最后今天', () => {
    expect(resolveHomeDefaultDate({
      queryDate: '20261214', todayHasData: true, latestAvailable: '20261218', today: '20261221',
    })).toBe('20261214')
    expect(resolveHomeDefaultDate({
      queryDate: '', todayHasData: true, latestAvailable: '20261218', today: '20261221',
    })).toBe('20261221')
    expect(resolveHomeDefaultDate({
      queryDate: 'bad', todayHasData: false, latestAvailable: '20261218', today: '20261221',
    })).toBe('20261218')
    expect(resolveHomeDefaultDate({
      queryDate: undefined, todayHasData: false, latestAvailable: '', today: '20261221',
    })).toBe('20261221')
  })

  it('legacy 最新可用日取 max(策略 catalog, zkfin 最新数据日)', async () => {
    const original = datasourceConfig.data.zkfinSource
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'))
    try {
      const latest = await getLatestHomeDay(deps({
        getStrategyCatalog: async () => [{ day: '20261214', hasLive: true } as never],
        getZkfinLatestDay: vi.fn(async () => '20261218'),
      }))
      expect(latest).toBe('20261218')

      const strategyNewer = await getLatestHomeDay(deps({
        getStrategyCatalog: async () => [{ day: '20261220', hasLive: true } as never],
        getZkfinLatestDay: vi.fn(async () => '20261218'),
      }))
      expect(strategyNewer).toBe('20261220')

      const zkfinOnly = await getLatestHomeDay(deps({
        getStrategyCatalog: async () => [],
        getZkfinLatestDay: vi.fn(async () => '20261218'),
      }))
      expect(zkfinOnly).toBe('20261218')

      const none = await getLatestHomeDay(deps({
        getStrategyCatalog: async () => [],
        getZkfinLatestDay: vi.fn(async () => ''),
      }))
      expect(none).toBe('')
    } finally {
      vi.useRealTimers()
      datasourceConfig.data.zkfinSource = original
    }
  })

  it('normalized 最新可用日仍合并 zkfin catalog，不走 legacy 探测', async () => {
    const original = datasourceConfig.data.zkfinSource
    datasourceConfig.data.zkfinSource = 'normalized'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'))
    try {
      const getZkfinLatestDay = vi.fn(async () => '20261201')
      const latest = await getLatestHomeDay(deps({
        getStrategyCatalog: async () => [{ day: '20261214', hasLive: true } as never],
        getZkfinCatalog: async () => [{ day: '20261218' }],
        getZkfinLatestDay,
      }))
      expect(latest).toBe('20261218')
      expect(getZkfinLatestDay).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      datasourceConfig.data.zkfinSource = original
    }
  })

  it('legacy D 卡优先按数据日期取资产：12-21 无当日数据不展示 12-18 资产', async () => {
    const original = datasourceConfig.data.zkfinSource
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    try {
      const stale = daily({ date: '2026-12-18', totalAssets: 1245841, netAssets: 825832 })
      const legacyAsset = vi.fn(async () => stale)
      const assetForDate = vi.fn(async (day: string) =>
        day === '20261218' ? daily({ date: '2026-12-18', sourceDay: '20261219', netAssets: 825832 }) : null)
      const dependencies = deps({
        getZkfinAsset: legacyAsset,
        getZkfinAssetForDate: assetForDate,
        getZkfinRange: async () => [],
        getZkfinRisks: async () => [],
        getZkfinPortfolios: async () => [],
      })

      const day21 = await loadZkfinCard('20261221', dependencies)
      expect(day21).toEqual({ status: 'ready', hasData: false, data: null })
      expect(legacyAsset).not.toHaveBeenCalled()

      const day18 = await loadZkfinCard('20261218', dependencies)
      expect(day18.hasData).toBe(true)
      expect(day18.data?.date).toBe('2026-12-18')
      expect(day18.data?.netAssets).toBe(825832)
      expect(assetForDate).toHaveBeenCalledWith('20261218')
    } finally {
      datasourceConfig.data.zkfinSource = original
    }
  })

  it('legacy 依赖返回的资产日期与所选日不符时按无数据处理', async () => {
    const original = datasourceConfig.data.zkfinSource
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    try {
      const mismatched = daily({ date: '2026-12-18', totalAssets: 1245841, netAssets: 825832 })
      const card = await loadZkfinCard('20261221', deps({
        getZkfinAssetForDate: async () => mismatched,
      }))
      expect(card).toEqual({ status: 'ready', hasData: false, data: null })
    } finally {
      datasourceConfig.data.zkfinSource = original
    }
  })
})
