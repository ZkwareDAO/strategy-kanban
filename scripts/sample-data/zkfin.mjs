import { join } from 'node:path'
import { ensureDir, writeJson, writeText } from './fsx.mjs'
import { toCsv } from './frontendV2.mjs'

const DAY_MS = 86400000
const round = (value) => Number(value.toFixed(2))
const pct = (current, previous) => previous === 0 ? null : Number(((current - previous) / Math.abs(previous)).toFixed(6))

const DAILY_HEADER = [
  'date', 'total_assets', 'net_assets', 'total_debts',
  'total_assets_change', 'total_assets_change_pct',
  'net_assets_change', 'net_assets_change_pct',
  'total_debts_change', 'total_debts_change_pct',
  'btc_value', 'eth_value', 'fil_value', 'usdt_value', 'fiat_value', 'other_value',
  'chaser_change', 'options_change', 'risk_count', 'analysis_triggered', 'updated_at',
]

const CATALOG_HEADER = [
  'schema_version', 'day', 'has_summary', 'has_analysis',
  'has_portfolios', 'has_debts', 'risk_count', 'updated_at',
]

const PORTFOLIO_HEADER = [
  'date', 'portfolio', 'parent_portfolio', 'currency',
  'balance', 'value_of_usdt', 'price', 'shares',
]

const DEBT_HEADER = ['date', 'name', 'currency', 'amount', 'portfolio', 'ch_name', 'column_name', 'type']
const RISK_HEADER = ['date', 'risk_id', 'category', 'level', 'content', 'source_part', 'raw_markdown']

/** 生成纯合成的 zkfin 结构化样例，不读取或复刻任何真实账户数据。 */
export function writeZkfinData({ sampleRoot, todayMs, days = 120 }) {
  const root = join(sampleRoot, 'zkfin-data')
  ensureDir(root)
  const records = []

  for (let i = 0; i < days; i += 1) {
    const ms = todayMs - (days - 1 - i) * DAY_MS
    const date = new Date(ms).toISOString().slice(0, 10)
    const totalDebts = 390000 + Math.sin(i / 6) * 9000
    const netAssets = 760000 + i * 4200 + Math.sin(i / 4) * 18000
    const totalAssets = netAssets + totalDebts
    records.push({ date, netAssets, totalAssets, totalDebts, index: i })
  }

  const previous = (record, offset = 1) => records[record.index - offset] ?? null
  const change = (record, key, offset) => {
    const base = offset === 'ytd'
      ? [...records].reverse().find((item) => item.date < `${record.date.slice(0, 4)}-01-01`)
      : previous(record, offset)
    if (!base) return { amount: null, pct: null }
    return {
      amount: round(record[key] - base[key]),
      pct: pct(record[key], base[key]),
    }
  }

  const dailyRows = records.map((record) => {
    const before = previous(record)
    const assetsChange = before ? round(record.totalAssets - before.totalAssets) : null
    const netChange = before ? round(record.netAssets - before.netAssets) : null
    const debtChange = before ? round(record.totalDebts - before.totalDebts) : null
    const riskCount = record.index % 5
    const triggered = record.index === records.length - 1 || record.index % 7 === 0
    const values = [0.35, 0.22, 0.08, 0.2, 0.09, 0.06]
      .map((ratio) => round(record.totalAssets * ratio))
    return [
      record.date, round(record.totalAssets), round(record.netAssets), round(record.totalDebts),
      assetsChange, before ? pct(record.totalAssets, before.totalAssets) : null,
      netChange, before ? pct(record.netAssets, before.netAssets) : null,
      debtChange, before ? pct(record.totalDebts, before.totalDebts) : null,
      ...values, triggered ? -20 : null, triggered ? -12180 : null,
      riskCount, triggered ? 1 : 0, `${record.date}T09:00:00Z`,
    ]
  })
  writeText(join(root, 'daily_summary.csv'), toCsv(DAILY_HEADER, dailyRows))

  const catalogRows = []
  for (const record of records) {
    const compact = record.date.replace(/-/g, '')
    const dir = join(root, compact)
    ensureDir(dir)
    const before = previous(record)
    const riskCount = record.index % 5
    const triggered = record.index === records.length - 1 || record.index % 7 === 0
    const changes = {}
    for (const [range, offset] of [['1d', 1], ['7d', 7], ['30d', 30], ['90d', 90], ['ytd', 'ytd']]) {
      changes[range] = {}
      for (const [key, column] of [['totalAssets', 'total_assets'], ['netAssets', 'net_assets'], ['totalDebts', 'total_debts']]) {
        const value = change(record, key, offset)
        changes[range][column] = value.amount
        changes[range][`${column}_pct`] = value.pct
      }
    }

    const summary = {
      schema_version: 1,
      date: record.date,
      captured_at: `${record.date}T09:00:00Z`,
      total_assets: round(record.totalAssets),
      net_assets: round(record.netAssets),
      total_debts: round(record.totalDebts),
      changes,
      currency_breakdown: ['btc', 'eth', 'fil', 'usdt', 'fiat', 'other'].map((currency, index) => ({
        currency,
        value_usdt: round(record.totalAssets * [0.35, 0.22, 0.08, 0.2, 0.09, 0.06][index]),
        ratio: [0.35, 0.22, 0.08, 0.2, 0.09, 0.06][index],
        change_1d_pct: before ? pct(record.totalAssets, before.totalAssets) : null,
      })),
      portfolio_movers: [
        { portfolio: 'DEMO_B15', value_usdt: 205000, change_1d_usdt: -1204, change_1d_pct: -0.0285 },
        { portfolio: 'DEMO_F1', value_usdt: 198000, change_1d_usdt: 2400, change_1d_pct: 0.0123 },
        { portfolio: 'DEMO_U', value_usdt: 107000, change_1d_usdt: -350, change_1d_pct: -0.0026 },
      ],
      risk_count: riskCount,
      risk_warning_ids: riskCount ? ['样例资产风险', '样例价格提醒'] : [],
    }
    writeJson(join(dir, 'summary.json'), summary)

    const portfolioRows = [
      [record.date, 'DEMO_B15', '样例量化母组合', 'USDT', '10000', '105000', '1', '10000'],
      [record.date, 'DEMO_B15', '样例量化母组合', 'BTC', '1.2', '100000', '83333', '1.2'],
      [record.date, 'DEMO_F1', '样例 FIL 组合', 'FIL', '50000', '198000', '3.96', '50000'],
      [record.date, 'DEMO_U', '样例稳健组合', 'USDT', '107000', '107000', '1', '107000'],
    ]
    writeText(join(dir, 'portfolios.csv'), toCsv(PORTFOLIO_HEADER, portfolioRows))
    writeText(join(dir, 'debts.csv'), toCsv(DEBT_HEADER, [
      [record.date, '样例借款 A', 'USDT', '-320000', 'DEMO_B15', '样例中文名称', '数字项目', 'borrow'],
      [record.date, '样例借款 B', 'BTC', '-0.85', 'DEMO_F1', '样例 BTC 负债', '币本位', 'borrow'],
    ]))

    const risks = []
    if (riskCount > 0) {
      risks.push([record.date, 'risk-asset', 'asset', 'warning', '合成样例：净资产日变动需要关注', 'daily', '**合成风险原文**：仅用于界面验证。'])
    }
    if (riskCount > 1) {
      risks.push([record.date, 'risk-price', 'price', 'info', '合成样例：BTC 价格波动提醒', 'price', ''])
    }
    if (riskCount > 2) {
      risks.push([record.date, 'risk-product', 'product', 'critical', '合成样例：某产品净值变动超阈值', 'product', ''])
    }
    writeText(join(dir, 'risk_warnings.csv'), toCsv(RISK_HEADER, risks))

    if (triggered && before) {
      const netChange = round(record.netAssets - before.netAssets)
      const analysis = {
        schema_version: 1,
        date: record.date,
        generated_at: `${record.date}T09:10:00Z`,
        detail_triggered: true,
        detail_threshold: 10000,
        summary: {
          net_assets: round(record.netAssets),
          net_assets_change: netChange,
          chaser_change: -20,
          options_change: -12180,
          debts_change: round(record.totalDebts - before.totalDebts),
          text: `合成样例：净资产 ${round(record.netAssets)} U，较昨日变动 ${netChange} U。`,
        },
        totals: {
          total_assets: { prev: round(before.totalAssets), curr: round(record.totalAssets), change: round(record.totalAssets - before.totalAssets), change_pct: pct(record.totalAssets, before.totalAssets) },
          total_debts: { prev: round(before.totalDebts), curr: round(record.totalDebts), change: round(record.totalDebts - before.totalDebts), change_pct: pct(record.totalDebts, before.totalDebts) },
          net_assets: { prev: round(before.netAssets), curr: round(record.netAssets), change: netChange, change_pct: pct(record.netAssets, before.netAssets) },
        },
        chaser: {
          market_value_change: -19.642,
          market_value_change_pct: -0.01974,
          cum_pnl: -49024.794,
          cum_pnl_pct: -0.9805,
          principal: 50000,
          drawdown_note: '合成样例：回撤处于关注区间',
        },
        options: {
          market_value_change: -12172.346,
          total_mv_change_pct: -0.0337,
          items: [
            { name: '样例 BTC 期权', mv_change: -9991.686, mv_change_pct: -0.04555 },
            { name: '样例 DeltaNeutral', mv_change: -2180.66, mv_change_pct: -0.0298 },
          ],
        },
        risk_points: [
          { type: 'asset', text: '合成样例：资产变化用于验证风险分组展示。' },
          { type: 'price_alert', asset: 'sol', action: '止损', price: 54.89, price_diff: 0.12 },
          { type: 'product', items: [{ name: 'DEMO_B15', mv_change_pct: -0.0285, mv_change: -1204.389, pnl_pct: -0.7336 }] },
          { type: 'positive_contributor', items: [{ name: 'DEMO_F1', currency: 'fil', market_value: 198906.059, pnl_pct: 0.13416 }] },
        ],
        markdown: '合成分析原文，不参与任何数值计算。',
      }
      writeJson(join(dir, 'analysis.json'), analysis)
      writeText(join(dir, 'report.md'), '# zkfin 合成日报\n\n本文件仅用于验证原文展示，不参与数值解析。\n')
    }

    catalogRows.push([
      1, compact, 1, triggered ? 1 : 0, 1, 1, riskCount, `${record.date}T09:00:00Z`,
    ])
  }

  writeText(join(root, 'catalog.csv'), toCsv(CATALOG_HEADER, catalogRows))
  return { days: records.length }
}
