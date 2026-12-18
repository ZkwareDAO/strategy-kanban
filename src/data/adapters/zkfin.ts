import type { CsvRow } from './parse'
import { readFlag, readNullableNumber, readString } from './parse'
import type {
  ZkfinAnalysis,
  ZkfinAnalysisRiskPoint,
  ZkfinCatalogDay,
  ZkfinChanges,
  ZkfinComparison,
  ZkfinCurrencyBreakdown,
  ZkfinDailyRow,
  ZkfinDebt,
  ZkfinMetricKey,
  ZkfinPortfolio,
  ZkfinPortfolioMover,
  ZkfinRangeKey,
  ZkfinRiskWarning,
  ZkfinSummary,
} from '@/models/zkfin'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function numberValue(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function boolValue(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true'
}

const METRIC_COLUMNS: Record<ZkfinMetricKey, string> = {
  totalAssets: 'total_assets',
  netAssets: 'net_assets',
  totalDebts: 'total_debts',
}

export function parseDailySummaryRows(rows: CsvRow[]): ZkfinDailyRow[] {
  return rows.flatMap((row) => {
    const date = readString(row, 'date')
    if (!date) return []
    return [{
      date,
      totalAssets: readNullableNumber(row, 'total_assets'),
      netAssets: readNullableNumber(row, 'net_assets'),
      totalDebts: readNullableNumber(row, 'total_debts'),
      totalAssetsChange: readNullableNumber(row, 'total_assets_change'),
      totalAssetsChangePct: readNullableNumber(row, 'total_assets_change_pct'),
      netAssetsChange: readNullableNumber(row, 'net_assets_change'),
      netAssetsChangePct: readNullableNumber(row, 'net_assets_change_pct'),
      totalDebtsChange: readNullableNumber(row, 'total_debts_change'),
      totalDebtsChangePct: readNullableNumber(row, 'total_debts_change_pct'),
      btcValue: readNullableNumber(row, 'btc_value'),
      ethValue: readNullableNumber(row, 'eth_value'),
      filValue: readNullableNumber(row, 'fil_value'),
      usdtValue: readNullableNumber(row, 'usdt_value'),
      fiatValue: readNullableNumber(row, 'fiat_value'),
      otherValue: readNullableNumber(row, 'other_value'),
      chaserChange: readNullableNumber(row, 'chaser_change'),
      optionsChange: readNullableNumber(row, 'options_change'),
      riskCount: readNullableNumber(row, 'risk_count'),
      analysisTriggered: readFlag(row, 'analysis_triggered'),
      updatedAt: readString(row, 'updated_at'),
    }]
  })
}

function parseChanges(raw: unknown): ZkfinChanges {
  const source = record(raw)
  const result: ZkfinChanges = {}
  for (const range of ['1d', '7d', '30d', '90d', 'ytd'] as ZkfinRangeKey[]) {
    if (!(range in source)) continue
    const values = record(source[range])
    result[range] = {}
    for (const [key, column] of Object.entries(METRIC_COLUMNS)) {
      const metric = key as ZkfinMetricKey
      const amount = numberValue(values[`${column}_change`])
      const pct = numberValue(values[`${column}_pct`] ?? values[`${column}_change_pct`])
      const hasField = [`${column}_change`, `${column}_pct`, `${column}_change_pct`]
        .some((key) => key in values)
      if (hasField) result[range]![metric] = { amount, pct }
    }
  }
  return result
}

export function parseSummary(raw: unknown): ZkfinSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const source = record(raw)
  const currencyBreakdown: ZkfinCurrencyBreakdown[] = Array.isArray(source.currency_breakdown)
    ? source.currency_breakdown.map((item) => {
      const row = record(item)
      return {
        currency: stringValue(row.currency),
        valueUsdt: numberValue(row.value_usdt),
        ratio: numberValue(row.ratio),
        change1dPct: numberValue(row.change_1d_pct),
      }
    })
    : []
  const portfolioMovers: ZkfinPortfolioMover[] = Array.isArray(source.portfolio_movers)
    ? source.portfolio_movers.map((item) => {
      const row = record(item)
      return {
        portfolio: stringValue(row.portfolio),
        valueUsdt: numberValue(row.value_usdt),
        change1dUsdt: numberValue(row.change_1d_usdt ?? row.change),
        change1dPct: numberValue(row.change_1d_pct),
      }
    })
    : []

  return {
    date: stringValue(source.date),
    capturedAt: stringValue(source.captured_at),
    totalAssets: numberValue(source.total_assets),
    netAssets: numberValue(source.net_assets),
    totalDebts: numberValue(source.total_debts),
    changes: parseChanges(source.changes),
    currencyBreakdown,
    portfolioMovers,
    riskCount: numberValue(source.risk_count),
    riskWarningIds: Array.isArray(source.risk_warning_ids)
      ? source.risk_warning_ids.filter((id): id is string => typeof id === 'string')
      : [],
  }
}

export function parseAnalysis(raw: unknown): ZkfinAnalysis | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const source = record(raw)
  const summary = record(source.summary)
  const totalsSource = record(source.totals)
  const totals: Partial<Record<ZkfinMetricKey, ZkfinComparison>> = {}
  for (const [key, column] of Object.entries(METRIC_COLUMNS)) {
    if (!(column in totalsSource)) continue
    const value = record(totalsSource[column])
    totals[key as ZkfinMetricKey] = {
      prev: numberValue(value.prev),
      curr: numberValue(value.curr),
      change: numberValue(value.change),
      changePct: numberValue(value.change_pct),
    }
  }
  const riskPoints: ZkfinAnalysisRiskPoint[] = Array.isArray(source.risk_points)
    ? source.risk_points.map((item) => {
      const value = record(item)
      return {
        ...value,
        type: stringValue(value.type) || 'other',
        text: stringValue(value.text) || undefined,
        content: stringValue(value.content) || undefined,
        asset: stringValue(value.asset) || undefined,
        action: stringValue(value.action) || undefined,
        price: numberValue(value.price),
        priceDiff: numberValue(value.price_diff),
        items: Array.isArray(value.items)
          ? value.items.map((entry) => record(entry))
          : undefined,
      }
    })
    : []

  return {
    date: stringValue(source.date),
    generatedAt: stringValue(source.generated_at),
    detailTriggered: boolValue(source.detail_triggered),
    detailThreshold: numberValue(source.detail_threshold),
    summary: {
      netAssets: numberValue(summary.net_assets),
      netAssetsChange: numberValue(summary.net_assets_change),
      chaserChange: numberValue(summary.chaser_change),
      optionsChange: numberValue(summary.options_change),
      debtsChange: numberValue(summary.debts_change),
      text: stringValue(summary.text),
    },
    totals,
    chaser: source.chaser && typeof source.chaser === 'object' ? record(source.chaser) : null,
    options: source.options && typeof source.options === 'object' ? record(source.options) : null,
    riskPoints,
    markdown: stringValue(source.markdown),
  }
}

export function parsePortfolioRows(rows: CsvRow[]): ZkfinPortfolio[] {
  return rows.map((row) => ({
    date: readString(row, 'date'),
    portfolio: readString(row, 'portfolio'),
    parentPortfolio: readString(row, 'parent_portfolio'),
    currency: readString(row, 'currency'),
    balance: readNullableNumber(row, 'balance'),
    valueOfUsdt: readNullableNumber(row, 'value_of_usdt'),
    price: readNullableNumber(row, 'price'),
    shares: readNullableNumber(row, 'shares'),
  }))
}

export function parseDebtRows(rows: CsvRow[]): ZkfinDebt[] {
  return rows.map((row) => ({
    date: readString(row, 'date'),
    name: readString(row, 'name'),
    currency: readString(row, 'currency'),
    amount: readNullableNumber(row, 'amount'),
    portfolio: readString(row, 'portfolio'),
    chName: readString(row, 'ch_name'),
    columnName: readString(row, 'column_name'),
    type: readString(row, 'type'),
  }))
}

export function parseRiskWarningRows(rows: CsvRow[]): ZkfinRiskWarning[] {
  return rows.map((row) => ({
    date: readString(row, 'date'),
    id: readString(row, 'risk_id'),
    category: readString(row, 'category') || 'other',
    level: readString(row, 'level'),
    content: readString(row, 'content'),
    sourcePart: readString(row, 'source_part'),
    rawMarkdown: readString(row, 'raw_markdown'),
  }))
}

export function parseZkfinCatalogRows(rows: CsvRow[]): ZkfinCatalogDay[] {
  return rows.flatMap((row) => {
    const day = readString(row, 'day')
    if (!day) return []
    return [{
      day,
      hasSummary: readFlag(row, 'has_summary'),
      hasAnalysis: readFlag(row, 'has_analysis'),
      hasPortfolios: readFlag(row, 'has_portfolios'),
      hasDebts: readFlag(row, 'has_debts'),
      riskCount: readNullableNumber(row, 'risk_count'),
      updatedAt: readString(row, 'updated_at'),
    }]
  })
}
