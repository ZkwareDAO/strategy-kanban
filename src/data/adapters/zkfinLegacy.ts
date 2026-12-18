import type { CsvRow } from './parse'
import type {
  ZkfinDailyRow,
  ZkfinDebt,
  ZkfinPortfolio,
  ZkfinRiskWarning,
} from '@/models/zkfin'

function text(row: CsvRow, ...keys: string[]): string {
  for (const key of keys) {
    if (row[key] !== undefined) return row[key].trim()
  }
  return ''
}

function number(row: CsvRow, ...keys: string[]): number | null {
  const raw = text(row, ...keys)
  if (!raw || raw === '-' || raw === '—') return null
  const normalized = raw.replace(/,/g, '').replace(/%$/, '')
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

function ratioChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null
  return (current - previous) / Math.abs(previous)
}

export function parseLegacyAssetReport(rows: CsvRow[]): ZkfinDailyRow[] {
  return rows.flatMap((row) => {
    const date = text(row, 'Date', 'date')
    if (!date) return []
    const totalAssets = number(row, 'total', 'total_assets')
    const netAssets = number(row, 'net_assets')
    const totalDebts = number(row, 'total_debts')
    return [{
      date,
      totalAssets,
      netAssets,
      totalDebts,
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
      riskCount: null,
      analysisTriggered: false,
      updatedAt: '',
    }]
  })
}

/** 只与明确选中的上一可用快照比较；不跨缺失日猜测，也不补 0。 */
export function applyPreviousAsset(
  current: ZkfinDailyRow,
  previous: ZkfinDailyRow | null,
): ZkfinDailyRow {
  if (!previous) return current
  const change = (key: 'totalAssets' | 'netAssets' | 'totalDebts') => {
    const value = current[key]
    const before = previous[key]
    return value !== null && before !== null ? value - before : null
  }
  return {
    ...current,
    totalAssetsChange: change('totalAssets'),
    totalAssetsChangePct: ratioChange(current.totalAssets, previous.totalAssets),
    netAssetsChange: change('netAssets'),
    netAssetsChangePct: ratioChange(current.netAssets, previous.netAssets),
    totalDebtsChange: change('totalDebts'),
    totalDebtsChangePct: ratioChange(current.totalDebts, previous.totalDebts),
  }
}

const OTHER_ASSET_COLUMNS = ['doge', 'shib', 'sol', 'zent', 'liquitidy', 'contract']

/** total-assets 宽表：已知六类之外的稳定列归入 other，动态列不在这里臆测。 */
export function applyLegacyTotalAssets(
  asset: ZkfinDailyRow,
  totalRows: CsvRow[],
): ZkfinDailyRow {
  const sameDate = totalRows.find((item) => text(item, 'Date', 'date') === asset.date)
  const onlyUndated = totalRows.length === 1 && !text(totalRows[0], 'Date', 'date')
    ? totalRows[0]
    : undefined
  // 不同日期的宽表不能挂到当前 asset 上；仅同日期或单行无 Date 时采用。
  const row = sameDate ?? onlyUndated
  if (!row) return asset
  const known = new Set(['Date', 'date', 'total', ...OTHER_ASSET_COLUMNS])
  const dynamicOther = Object.keys(row)
    .filter((key) => !known.has(key) && !['fil', 'btc', 'eth', 'usdt', 'fiat'].includes(key))
  const extraValues = [...OTHER_ASSET_COLUMNS, ...dynamicOther]
    .map((key) => number(row, key))
    .filter((value): value is number => value !== null)
  return {
    ...asset,
    totalAssets: asset.totalAssets ?? number(row, 'total'),
    filValue: number(row, 'fil'),
    btcValue: number(row, 'btc'),
    ethValue: number(row, 'eth'),
    usdtValue: number(row, 'usdt'),
    fiatValue: number(row, 'fiat'),
    otherValue: extraValues.length
      ? extraValues.reduce((sum, value) => sum + value, 0)
      : null,
  }
}

export function parseLegacyPortfolios(rows: CsvRow[]): ZkfinPortfolio[] {
  return rows.map((row) => ({
    date: text(row, 'Date', 'date'),
    portfolio: text(row, 'portfolio', 'Portfolio'),
    parentPortfolio: text(row, 'parent_portfolio', 'ParentPortfolio'),
    currency: text(row, 'currency', 'Currency'),
    balance: number(row, 'balance', 'Balance'),
    valueOfUsdt: number(row, 'value_of_usdt'),
    price: number(row, 'Price', 'price'),
    shares: number(row, 'shares'),
  }))
}

export function parseLegacyDebtRows(rows: CsvRow[]): ZkfinDebt[] {
  return rows.map((row) => ({
    date: text(row, 'Date', 'date'),
    name: text(row, 'name', 'Name'),
    currency: text(row, 'currency', 'Currency'),
    amount: number(row, 'amount'),
    portfolio: text(row, 'portfolio'),
    chName: text(row, 'ch_name'),
    columnName: text(row, 'column_name'),
    type: text(row, 'type'),
  }))
}

// 具体前缀必须先于「资产」匹配，否则「Chaser 资产风险提示」会被误归为 asset。
const CATEGORY_BY_PREFIX: Array<[string, string]> = [
  ['净资产', 'net_asset'],
  ['Chaser', 'chaser'],
  ['期权', 'options'],
  ['contract', 'contract'],
  ['产品', 'product'],
  ['Portfolio', 'portfolio_net'],
  ['portfolio', 'portfolio_net'],
  ['价格', 'price'],
  ['price', 'price'],
  ['option', 'options'],
  ['net_asset', 'net_asset'],
  ['asset', 'asset'],
  ['资产', 'asset'],
]

function inferCategory(id: string): string {
  for (const [prefix, category] of CATEGORY_BY_PREFIX) {
    if (id.includes(prefix)) return category
  }
  return 'other'
}

export function parseLegacyRiskRows(
  rows: CsvRow[],
  date: string,
  part: 1 | 2,
): ZkfinRiskWarning[] {
  return rows.flatMap((row) => {
    const id = text(row, '风险编号', 'risk_id')
    const content = text(row, '风险内容', 'content', 'raw_markdown')
    if (!id && !content) return []
    return [{
      date,
      id,
      category: inferCategory(id),
      level: '',
      content,
      sourcePart: part === 1 ? 'part1' : 'part2',
      rawMarkdown: content,
    }]
  })
}

/** 编号和原文都相同才视为跨 part 重复。 */
export function dedupeLegacyRisks(risks: ZkfinRiskWarning[]): ZkfinRiskWarning[] {
  const seen = new Set<string>()
  return risks.filter((risk) => {
    const key = `${risk.id}\u0000${risk.content}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
