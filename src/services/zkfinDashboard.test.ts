import { describe, expect, it } from 'vitest'
import type { ZkfinDailyRow, ZkfinPortfolio } from '@/models/zkfin'
import {
  aggregatePortfolios,
  buildCurrencyBreakdown,
  computeRangeChange,
  filterTrendRows,
  resolveRangeChange,
} from './zkfinDashboard'
import type { ZkfinSummary } from '@/models/zkfin'

function row(date: string, netAssets: number, totalAssets = netAssets + 100) {
  return {
    date,
    netAssets,
    totalAssets,
    totalDebts: 100,
    netAssetsChange: null,
    netAssetsChangePct: null,
    btcValue: null,
    ethValue: null,
    filValue: null,
    usdtValue: null,
    fiatValue: null,
    otherValue: null,
  } as ZkfinDailyRow
}

describe('zkfin 区间变动', () => {
  const rows = [
    row('2026-12-01', 700),
    row('2026-12-11', 800),
    row('2026-12-18', 900),
    row('2025-12-31', 600),
  ]

  it('7 天取目标日或之前最近可用日，不补自然日', () => {
    const change = computeRangeChange(rows, '2026-12-18', 7, 'netAssets')
    expect(change).toEqual({ amount: 100, pct: 0.125, baseDate: '2026-12-11' })
  })

  it('基期不足时返回 null，而不是用当前日冒充 30 日变动', () => {
    expect(computeRangeChange(rows.slice(1, 3), '2026-12-18', 30, 'netAssets')).toBeNull()
  })

  it('YTD 使用上一年最后一个可用日作为基期', () => {
    const change = computeRangeChange(rows, '2026-12-18', 'ytd', 'netAssets')
    expect(change).toEqual({ amount: 300, pct: 0.5, baseDate: '2025-12-31' })
  })

  it('summary.changes 优先于 daily rows，且当前日缺 daily row 仍可显示', () => {
    const summary = {
      changes: {
        '7d': { netAssets: { amount: 12345, pct: 0.0678 } },
        ytd: { totalAssets: { amount: null, pct: 0.12 } },
      },
    } as ZkfinSummary
    expect(resolveRangeChange([], '2026-12-18', '7d', 'netAssets', summary)).toEqual({
      amount: 12345,
      pct: 0.0678,
      baseDate: '',
    })
    expect(resolveRangeChange(rows.slice(2, 3), '2026-12-18', '30d', 'netAssets', summary)).toBeNull()
    expect(resolveRangeChange(rows, '2026-12-18', '7d', 'netAssets', null)).toEqual({
      amount: 100, pct: 0.125, baseDate: '2026-12-11',
    })
  })

  it('趋势按可用日过滤，范围起始日之前不补点', () => {
    expect(filterTrendRows(rows, '2026-12-18', 7).map((item) => item.date)).toEqual([
      '2026-12-11',
      '2026-12-18',
    ])
  })
})

describe('zkfin 结构聚合', () => {
  it('币种缺失 ratio 时按当前已知币种市值计算，合计为 100%', () => {
    const currencies = buildCurrencyBreakdown(null, row('2026-12-18', 800))
    const fallback = buildCurrencyBreakdown({
      date: '2026-12-18',
      capturedAt: '',
      totalAssets: 100,
      netAssets: 80,
      totalDebts: 20,
      changes: {},
      riskCount: null,
      riskWarningIds: [],
      currencyBreakdown: [
        { currency: 'btc', valueUsdt: 60, ratio: null, change1dPct: null },
        { currency: 'usdt', valueUsdt: 40, ratio: null, change1dPct: null },
      ],
      portfolioMovers: [],
    }, null)
    expect(currencies).toEqual([])
    expect(fallback.map((item) => item.ratio)).toEqual([0.6, 0.4])
  })

  it('组合按 portfolio+parent 汇总，并与上一可用日计算变动', () => {
    const current: ZkfinPortfolio[] = [
      { portfolio: 'B15', parentPortfolio: 'P1', currency: 'USDT', valueOfUsdt: 120 },
      { portfolio: 'B15', parentPortfolio: 'P1', currency: 'BTC', valueOfUsdt: 80 },
    ] as ZkfinPortfolio[]
    const previous: ZkfinPortfolio[] = [
      { portfolio: 'B15', parentPortfolio: 'P1', currency: 'USDT', valueOfUsdt: 100 },
    ] as ZkfinPortfolio[]
    const groups = aggregatePortfolios(current, previous)
    expect(groups).toHaveLength(1)
    expect(groups[0].value).toBe(200)
    expect(groups[0].previousValue).toBe(100)
    expect(groups[0].change).toBe(100)
    expect(groups[0].changePct).toBe(1)
  })
})
