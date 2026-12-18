export type ZkfinMetricKey = 'totalAssets' | 'netAssets' | 'totalDebts'
export type ZkfinRangeKey = '1d' | '7d' | '30d' | '90d' | 'ytd'

export interface ZkfinMetricChange {
  amount: number | null
  pct: number | null
}

export type ZkfinChanges = Partial<
  Record<ZkfinRangeKey, Partial<Record<ZkfinMetricKey, ZkfinMetricChange>>>
>

export interface ZkfinDailyRow {
  date: string
  /** legacy：该业务日期快照的来源目录日 YYYYMMDD（目录日可能早于/晚于表内 Date） */
  sourceDay?: string
  totalAssets: number | null
  netAssets: number | null
  totalDebts: number | null
  totalAssetsChange: number | null
  totalAssetsChangePct: number | null
  netAssetsChange: number | null
  netAssetsChangePct: number | null
  totalDebtsChange: number | null
  totalDebtsChangePct: number | null
  btcValue: number | null
  ethValue: number | null
  filValue: number | null
  usdtValue: number | null
  fiatValue: number | null
  otherValue: number | null
  chaserChange: number | null
  optionsChange: number | null
  riskCount: number | null
  analysisTriggered: boolean
  updatedAt: string
}

export interface ZkfinCurrencyBreakdown {
  currency: string
  valueUsdt: number | null
  ratio: number | null
  change1dPct: number | null
}

export interface ZkfinPortfolioMover {
  portfolio: string
  valueUsdt: number | null
  change1dUsdt: number | null
  change1dPct: number | null
}

export interface ZkfinSummary {
  date: string
  capturedAt: string
  totalAssets: number | null
  netAssets: number | null
  totalDebts: number | null
  changes: ZkfinChanges
  currencyBreakdown: ZkfinCurrencyBreakdown[]
  portfolioMovers: ZkfinPortfolioMover[]
  riskCount: number | null
  riskWarningIds: string[]
}

export interface ZkfinComparison {
  prev: number | null
  curr: number | null
  change: number | null
  changePct: number | null
}

export interface ZkfinAnalysisRiskPoint {
  type: string
  text?: string
  content?: string
  asset?: string
  action?: string
  price?: number | null
  priceDiff?: number | null
  items?: Record<string, unknown>[]
  [key: string]: unknown
}

export interface ZkfinAnalysis {
  date: string
  generatedAt: string
  detailTriggered: boolean
  detailThreshold: number | null
  summary: {
    netAssets: number | null
    netAssetsChange: number | null
    chaserChange: number | null
    optionsChange: number | null
    debtsChange: number | null
    text: string
  }
  totals: Partial<Record<ZkfinMetricKey, ZkfinComparison>>
  chaser: Record<string, unknown> | null
  options: Record<string, unknown> | null
  riskPoints: ZkfinAnalysisRiskPoint[]
  markdown: string
}

export interface ZkfinRiskWarning {
  date: string
  id: string
  category: string
  level: string
  content: string
  sourcePart: string
  rawMarkdown: string
}

export interface ZkfinPortfolio {
  date: string
  portfolio: string
  parentPortfolio: string
  currency: string
  balance: number | null
  valueOfUsdt: number | null
  price: number | null
  shares: number | null
}

export interface ZkfinDebt {
  date: string
  name: string
  currency: string
  amount: number | null
  portfolio: string
  chName: string
  columnName: string
  type: string
}

export interface ZkfinCatalogDay {
  day: string
  hasSummary: boolean
  hasAnalysis: boolean
  hasPortfolios: boolean
  hasDebts: boolean
  riskCount: number | null
  updatedAt: string
}

export type ZkfinBundleBlock = 'asset' | 'summary' | 'analysis' | 'risks' | 'portfolios' | 'debts'

export interface ZkfinDayBundle {
  /** legacy 当日 asset-report；normalized 仍从 daily_summary 取 */
  asset?: ZkfinDailyRow | null
  summary: ZkfinSummary | null
  analysis: ZkfinAnalysis | null
  risks: ZkfinRiskWarning[]
  portfolios: ZkfinPortfolio[]
  debts: ZkfinDebt[]
  /** 单文件网络/5xx 错误；404 不写入，仍按缺失降级 */
  errors?: Partial<Record<ZkfinBundleBlock, string>>
}
