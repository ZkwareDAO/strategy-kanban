import { describe, expect, it } from 'vitest'
import {
  parseAnalysis,
  parseDailySummaryRows,
  parseDebtRows,
  parsePortfolioRows,
  parseRiskWarningRows,
  parseSummary,
} from './zkfin'

describe('zkfin adapters', () => {
  it('解析每日汇总并保留空值，不把缺失数字变成 0', () => {
    const rows = parseDailySummaryRows([
      {
        date: '2026-12-16',
        total_assets: '1201160',
        net_assets: '802580',
        total_debts: '398570',
        net_assets_change: '-18130',
        net_assets_change_pct: '-0.0221',
        btc_value: '100.5',
        risk_count: '6',
        analysis_triggered: '1',
      },
      { date: '2026-12-17', net_assets: 'not-a-number' },
      { total_assets: '1' },
    ])

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      date: '2026-12-16',
      totalAssets: 1201160,
      netAssets: 802580,
      totalDebts: 398570,
      netAssetsChange: -18130,
      netAssetsChangePct: -0.0221,
      btcValue: 100.5,
      riskCount: 6,
      analysisTriggered: true,
    })
    expect(rows[0].chaserChange).toBeNull()
    expect(rows[1].netAssets).toBeNull()
  })

  it('解析 summary 的区间变动、币种和异动，缺字段降级为空集合', () => {
    const summary = parseSummary({
      date: '2026-12-16',
      captured_at: '2026-12-16T09:00:00Z',
      total_assets: 1201160,
      net_assets: 802580,
      total_debts: 398570,
      changes: {
        '7d': { net_assets_change: 1000, net_assets_pct: 0.01 },
        ytd: { net_assets_pct: null },
      },
      currency_breakdown: [
        { currency: 'btc', value_usdt: 100, ratio: 0.5, change_1d_pct: -0.02 },
        { currency: 'bad', value_usdt: 'x' },
      ],
      portfolio_movers: [
        { portfolio: 'B15', value_usdt: 200, change_1d_usdt: -20, change_1d_pct: -0.1 },
      ],
    })

    expect(summary).not.toBeNull()
    expect(summary?.changes['7d']?.netAssets).toEqual({ amount: 1000, pct: 0.01 })
    expect(summary?.changes.ytd?.netAssets.pct).toBeNull()
    expect(summary?.currencyBreakdown).toHaveLength(2)
    expect(summary?.currencyBreakdown[1].valueUsdt).toBeNull()
    expect(summary?.portfolioMovers[0].portfolio).toBe('B15')
    expect(parseSummary(null)).toBeNull()
  })

  it('解析分析 JSON 的结构化原文与风险点，不从 Markdown 抽数值', () => {
    const analysis = parseAnalysis({
      detail_triggered: false,
      detail_threshold: 10000,
      summary: { text: '仅总结', net_assets: 802580, chaser_change: -20 },
      totals: { net_assets: { prev: 820700, curr: 802580, change: -18120 } },
      risk_points: [{ type: 'asset', text: '风险说明' }, { type: 'unknown', content: '兜底' }],
      markdown: '不应作为指标来源',
    })

    expect(analysis?.detailTriggered).toBe(false)
    expect(analysis?.summary.text).toBe('仅总结')
    expect(analysis?.summary.chaserChange).toBe(-20)
    expect(analysis?.totals.netAssets?.prev).toBe(820700)
    expect(analysis?.riskPoints).toHaveLength(2)
    expect(analysis?.markdown).toBe('不应作为指标来源')
  })

  it('解析组合、负债和风险 CSV，非法数字保留 null', () => {
    const portfolios = parsePortfolioRows([
      { portfolio: 'B15', parent_portfolio: '母组合', currency: 'USDT', balance: '10', value_of_usdt: '10', price: '1' },
    ])
    const debts = parseDebtRows([
      { name: '借款', currency: 'USDT', amount: '-6440', ch_name: '中文', column_name: '列', portfolio: 'B15' },
      { name: '空值', amount: '' },
    ])
    const risks = parseRiskWarningRows([
      { risk_id: 'r1', category: 'asset', level: 'warning', content: '内容', raw_markdown: '**原文**' },
    ])

    expect(portfolios[0].valueOfUsdt).toBe(10)
    expect(portfolios[0].parentPortfolio).toBe('母组合')
    expect(debts[0].amount).toBe(-6440)
    expect(debts[1].amount).toBeNull()
    expect(risks[0]).toMatchObject({ id: 'r1', category: 'asset', content: '内容' })
  })
})
