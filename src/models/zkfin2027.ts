/**
 * 新版 zkfin2027 报告模型（只读）。
 *
 * 数值字段在报告中多为字符串，这里保留原样字符串，仅由展示层格式化，
 * 避免前端改写数据口径；字段缺失时统一为 null。
 */
export interface Zkfin2027Header {
  date: string | null
  dataTimepoint: string | null
  runId: string | null
  ruleVersion: string | null
  configEffectiveDates: Record<string, string>
  configSha256: Record<string, string>
  rawManifestSummary: string | null
  generatedAt: string | null
}

export interface Zkfin2027Token {
  token: string
  quantity: string | null
  priceU: string | null
  valueU: string | null
}

export interface Zkfin2027UnpricedToken {
  token: string
  quantity: string | null
}

export interface Zkfin2027Totals {
  totalAssetsU: string | null
  totalLiabilitiesU: string | null
  netAssetsU: string | null
  liabilitiesPending: boolean
  tokens: Zkfin2027Token[]
  unpriced: Zkfin2027UnpricedToken[]
}

export interface Zkfin2027LiabilityItem {
  name: string | null
  kind: string | null
  currency: string | null
  amount: string | null
  priceU: string | null
  valueU: string | null
  note: string | null
}

export interface Zkfin2027Liabilities {
  items: Zkfin2027LiabilityItem[]
  totalU: string | null
  pending: boolean
}

export interface Zkfin2027Balance {
  currency: string | null
  equity: string | null
  available: string | null
  marginUsed: string | null
  unrealizedPnl: string | null
  updateMs: string | null
}

export interface Zkfin2027SelfServiceBalance {
  exchange: string | null
  account: string | null
  instrumentType: string | null
  source: string | null
  endpoint: string | null
  collectedAt: string | null
  ok: boolean | null
  httpStatus: string | null
  code: string | null
  message: string | null
  reason: string | null
  errorKind: string | null
  serverTimeMs: string | null
  balances: Zkfin2027Balance[]
}

export interface Zkfin2027Account {
  source: string | null
  venue: string | null
  account: string | null
  address: string | null
  tokens: Zkfin2027Token[]
  totalU: string | null
}

export interface Zkfin2027Report {
  header: Zkfin2027Header
  totals: Zkfin2027Totals
  liabilities: Zkfin2027Liabilities
  selfServiceBalance: Zkfin2027SelfServiceBalance | null
  pmMainBalance: Zkfin2027SelfServiceBalance | null
  accounts: Zkfin2027Account[]
}

export interface Zkfin2027Index {
  dates: string[]
  latest: string
}
