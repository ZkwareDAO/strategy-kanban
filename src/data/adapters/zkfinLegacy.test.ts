import { describe, expect, it } from 'vitest'
import {
  applyLegacyTotalAssets,
  applyPreviousAsset,
  parseLegacyAssetReport,
  parseLegacyDebtRows,
  parseLegacyPortfolios,
  parseLegacyRiskRows,
} from './zkfinLegacy'

describe('legacy zkfin 表头适配', () => {
  it('asset-report 的 total 映射 totalAssets，空值不变 0，千分位可解析', () => {
    const rows = [{
      Date: '2026-12-17',
      total: '1,200,000.50',
      net_assets: '',
      total_debts: '400,000',
    }]
    const [asset] = parseLegacyAssetReport(rows)
    expect(asset).toMatchObject({
      date: '2026-12-17',
      totalAssets: 1200000.5,
      netAssets: null,
      totalDebts: 400000,
    })
  })

  it('total-assets 仅在同日期或单行无 Date 时合并，不把其它日期宽表挂到当前 asset', () => {
    const asset = parseLegacyAssetReport([{
      Date: '2026-12-17', total: '1200', net_assets: '800', total_debts: '400',
    }])[0]
    const otherDate = applyLegacyTotalAssets(asset, [{
      Date: '2026-12-16', total: '999', btc: '100',
    }])
    expect(otherDate.totalAssets).toBe(1200)
    expect(otherDate.btcValue).toBeNull()

    const undatedSingle = applyLegacyTotalAssets(asset, [{ total: '1200', btc: '100' }])
    expect(undatedSingle.btcValue).toBe(100)

    const multiUndated = applyLegacyTotalAssets(asset, [
      { total: '1200', btc: '100' },
      { total: '1200', btc: '200' },
    ])
    expect(multiUndated.btcValue).toBeNull()
  })

  it('上一明确快照计算日变动，基期为 0 时幅度为 null', () => {
    const current = parseLegacyAssetReport([{ Date: '2026-12-17', total: '120', net_assets: '80', total_debts: '40' }])[0]
    const previous = parseLegacyAssetReport([{ Date: '2026-12-16', total: '100', net_assets: '0', total_debts: '40' }])[0]
    const changed = applyPreviousAsset(current, previous)
    expect(changed.netAssetsChange).toBe(80)
    expect(changed.netAssetsChangePct).toBeNull()
    expect(changed.totalAssetsChange).toBe(20)
    expect(changed.totalAssetsChangePct).toBe(0.2)
  })

  it('product-positions 缺少 parent 时保留空字符串，Price 与千分位正确映射', () => {
    const rows = [{
      Date: '2026-12-17',
      portfolio: 'DEMO_P',
      currency: 'USDT',
      balance: '1,000',
      value_of_usdt: '2,000.25',
      Price: '1.00',
      shares: '',
    }]
    const [portfolio] = parseLegacyPortfolios(rows)
    expect(portfolio).toMatchObject({
      date: '2026-12-17', portfolio: 'DEMO_P', parentPortfolio: '',
      valueOfUsdt: 2000.25, price: 1, shares: null,
    })
  })

  it('debts 的大写 Date 可映射，搜索字段与金额保留', () => {
    const rows = [{
      Date: '2026-12-17', name: 'DEMO_LOAN', currency: 'USDT', amount: '-1,000',
      portfolio: 'DEMO_P', ch_name: '合成名称', column_name: '合成列', type: 'loan',
    }]
    const [debt] = parseLegacyDebtRows(rows)
    expect(debt.date).toBe('2026-12-17')
    expect(debt.amount).toBe(-1000)
    expect(debt.chName).toBe('合成名称')
  })

  it('风险两列映射 risk_id/content，未知 category=other、level 为空', () => {
    const risks = parseLegacyRiskRows([
      { '风险编号': 'price-demo', '风险内容': '合成价格风险' },
      { '风险编号': 'unknown-demo', '风险内容': '合成未知资产风险' },
      { '风险编号': 'Chaser 资产风险提示', '风险内容': '合成 Chaser 风险' },
      { '风险编号': '期权 资产风险提示', '风险内容': '合成期权风险' },
      { '风险编号': '产品资产风险提示', '风险内容': '合成产品风险' },
      { '风险编号': '资产风险提示1', '风险内容': '合成资产风险' },
    ], '2026-12-17', 1)
    expect(risks[0]).toMatchObject({
      id: 'price-demo', category: 'price', level: '', sourcePart: 'part1',
      content: '合成价格风险', date: '2026-12-17',
    })
    expect(risks[1].category).toBe('other')
    expect(risks[2].category).toBe('chaser')
    expect(risks[3].category).toBe('options')
    expect(risks[4].category).toBe('product')
    expect(risks[5].category).toBe('asset')
  })
})
