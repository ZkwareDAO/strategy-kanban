import type {
  Zkfin2027Account,
  Zkfin2027Balance,
  Zkfin2027Header,
  Zkfin2027Index,
  Zkfin2027Liabilities,
  Zkfin2027LiabilityItem,
  Zkfin2027Report,
  Zkfin2027SelfServiceBalance,
  Zkfin2027Token,
  Zkfin2027Totals,
  Zkfin2027UnpricedToken,
} from '@/models/zkfin2027'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 报告里的标量字段多为字符串，也可能是数字；其余类型视为缺失。 */
function text(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function textMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  const result: Record<string, string> = {}
  for (const [key, raw] of Object.entries(value)) {
    const item = text(raw)
    if (item !== null) result[key] = item
  }
  return result
}

function booleanOrNull(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

function parseTokens(value: unknown): Zkfin2027Token[] {
  if (!Array.isArray(value)) return []
  const tokens: Zkfin2027Token[] = []
  for (const raw of value) {
    if (!isRecord(raw)) continue
    tokens.push({
      token: text(raw.token) ?? '',
      quantity: text(raw.quantity),
      priceU: text(raw.price_u),
      valueU: text(raw.value_u),
    })
  }
  return tokens
}

function parseUnpriced(value: unknown): Zkfin2027UnpricedToken[] {
  if (!Array.isArray(value)) return []
  const unpriced: Zkfin2027UnpricedToken[] = []
  for (const raw of value) {
    if (typeof raw === 'string') {
      const token = text(raw)
      if (token) unpriced.push({ token, quantity: null })
      continue
    }
    if (!isRecord(raw)) continue
    const token = text(raw.token)
    const quantity = text(raw.quantity)
    if (token === null && quantity === null) continue
    unpriced.push({ token: token ?? '', quantity })
  }
  return unpriced
}

function parseTotals(value: unknown): Zkfin2027Totals {
  const source = isRecord(value) ? value : {}
  return {
    totalAssetsU: text(source.total_assets_u),
    totalLiabilitiesU: text(source.total_liabilities_u),
    netAssetsU: text(source.net_assets_u),
    liabilitiesPending: source.liabilities_pending === true,
    tokens: parseTokens(source.tokens),
    unpriced: parseUnpriced(source.unpriced),
  }
}

function parseLiabilityItems(value: unknown): Zkfin2027LiabilityItem[] {
  if (!Array.isArray(value)) return []
  const items: Zkfin2027LiabilityItem[] = []
  for (const raw of value) {
    if (!isRecord(raw)) continue
    items.push({
      name: text(raw.name),
      kind: text(raw.kind),
      currency: text(raw.currency),
      amount: text(raw.amount),
      priceU: text(raw.price_u),
      valueU: text(raw.value_u),
      note: text(raw.note),
    })
  }
  return items
}

function parseLiabilities(value: unknown): Zkfin2027Liabilities {
  const source = isRecord(value) ? value : {}
  return {
    items: parseLiabilityItems(source.items),
    totalU: text(source.total_u),
    pending: source.pending === true,
  }
}

function parseBalances(value: unknown): Zkfin2027Balance[] {
  if (!Array.isArray(value)) return []
  const balances: Zkfin2027Balance[] = []
  for (const raw of value) {
    if (!isRecord(raw)) continue
    balances.push({
      currency: text(raw.currency),
      equity: text(raw.equity),
      available: text(raw.available),
      marginUsed: text(raw.margin_used),
      unrealizedPnl: text(raw.unrealized_pnl),
      updateMs: text(raw.update_ms),
    })
  }
  return balances
}

function parseSelfServiceBalance(value: unknown): Zkfin2027SelfServiceBalance | null {
  if (!isRecord(value)) return null
  return {
    exchange: text(value.exchange),
    account: text(value.account),
    instrumentType: text(value.instrument_type),
    source: text(value.source),
    endpoint: text(value.endpoint),
    collectedAt: text(value.collected_at),
    ok: booleanOrNull(value.ok),
    httpStatus: text(value.http_status),
    code: text(value.code),
    message: text(value.message),
    reason: text(value.reason),
    errorKind: text(value.error_kind),
    serverTimeMs: text(value.server_time_ms),
    balances: parseBalances(value.balances),
  }
}

function parseHeader(value: unknown): Zkfin2027Header {
  const source = isRecord(value) ? value : {}
  return {
    date: text(source.date),
    dataTimepoint: text(source.data_timepoint),
    runId: text(source.run_id),
    ruleVersion: text(source.rule_version),
    configEffectiveDates: textMap(source.config_effective_dates),
    configSha256: textMap(source.config_sha256),
    rawManifestSummary: text(source.raw_manifest_summary),
    generatedAt: text(source.generated_at),
  }
}

function parseAccounts(value: unknown): Zkfin2027Account[] {
  if (!Array.isArray(value)) return []
  const accounts: Zkfin2027Account[] = []
  for (const raw of value) {
    if (!isRecord(raw)) continue
    accounts.push({
      source: text(raw.source),
      venue: text(raw.venue),
      account: text(raw.account),
      address: text(raw.address),
      tokens: parseTokens(raw.tokens),
      totalU: text(raw.total_u),
    })
  }
  return accounts
}

export function parseZkfin2027Report(raw: unknown): Zkfin2027Report {
  const source = isRecord(raw) ? raw : {}
  return {
    header: parseHeader(source.header),
    totals: parseTotals(source.totals),
    liabilities: parseLiabilities(source.liabilities),
    selfServiceBalance: parseSelfServiceBalance(source.self_service_balance),
    pmMainBalance: parseSelfServiceBalance(source.pm_main_balance),
    accounts: parseAccounts(source.accounts),
  }
}

/** 日期索引容错：只保留合法的 YYYY-MM-DD，去重；latest 非法时回退最大日期。 */
export function parseZkfin2027Index(raw: unknown): Zkfin2027Index {
  const source = isRecord(raw) ? raw : {}
  const dates: string[] = []
  const seen = new Set<string>()
  if (Array.isArray(source.dates)) {
    for (const item of source.dates) {
      const date = text(item)
      if (!date || !DATE_RE.test(date) || seen.has(date)) continue
      seen.add(date)
      dates.push(date)
    }
  }
  const latestRaw = text(source.latest)
  const latest = latestRaw && seen.has(latestRaw)
    ? latestRaw
    : (dates.length > 0 ? [...dates].sort().at(-1)! : '')
  return { dates, latest }
}
