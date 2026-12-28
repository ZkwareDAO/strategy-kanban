import type {
  Zkfin2027Account,
  Zkfin2027Liabilities,
  Zkfin2027LiabilityItem,
  Zkfin2027Report,
  Zkfin2027Token,
} from '@/models/zkfin2027'
import { formatAmount } from '@/utils/numberFormat'

export const TOKEN_CHART_TOP_N = 8
export const MIN_TOKEN_VALUE_U = 10
export const HISTORY_WINDOW_DAYS = 7
export const TOKEN_CHART_COLORS = [
  '#257de0',
  '#f47230',
  '#00b894',
  '#f2a600',
  '#ee7fac',
  '#008a17',
  '#6a4ce2',
  '#ec4647',
] as const
export const OTHER_SLICE_COLOR = '#94a3b8'

export interface TokenShareRow {
  token: string
  quantity: string | null
  priceU: string | null
  valueU: string | null
  value: number | null
  share: number | null
}

export interface TokenChartSlice {
  key: string
  name: string
  fullName: string
  value: number
  // 合并切片（如「其他」）无单一数量，置 null 由图例省略
  quantity: string | null
  share: number
  color: string
}

export interface LiabilityBreakdown {
  total: number | null
  otherTotal: number
  negativeTotal: number
  otherCount: number
  negativeCount: number
  otherShare: number | null
  negativeShare: number | null
}

export function parseNumericText(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

export function formatMoneyText(raw: string | null | undefined): string {
  const value = parseNumericText(raw)
  return value === null ? '—' : formatAmount(value)
}

export function formatMoneyNumber(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? formatAmount(value) : '—'
}

export function formatSharePercent(share: number | null | undefined): string {
  return typeof share === 'number' && Number.isFinite(share)
    ? `${(share * 100).toFixed(2)}%`
    : '—'
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function shortTokenName(token: string): string {
  if (token.length <= 12) return token
  return `${token.slice(0, 6)}…${token.slice(-4)}`
}

/** 展示用代币名：短符号统一大写（btc → BTC）；超长名称保持原文，避免改动地址类名称的大小写。 */
export function tokenDisplayName(token: string | null | undefined): string {
  const text = token ?? ''
  if (!text) return '—'
  return text.length <= 12 ? text.toUpperCase() : text
}

/** 环形图图例名：短符号大写，超长名称截断显示。 */
export function tokenChartLabel(token: string): string {
  if (!token) return '—'
  return token.length <= 12 ? tokenDisplayName(token) : shortTokenName(token)
}

/**
 * 代币美元价值统一口径：value_u 优先（生成端已按 数量×价格 落值）；
 * 缺 value_u 时按 数量×价格 换算；两者皆缺按缺失（null）处理，绝不用数量冒充 U。
 */
export function resolveTokenValueU(token: Zkfin2027Token): number | null {
  const direct = parseNumericText(token.valueU)
  if (direct !== null) return direct
  const quantity = parseNumericText(token.quantity)
  const price = parseNumericText(token.priceU)
  return quantity !== null && price !== null ? quantity * price : null
}

/**
 * 分代币价值与占比。占比统一以总资产为分母（合计行占比 100%）；
 * 总资产缺失时回退代币价值合计，避免编造。
 */
export function buildTokenShareRows(
  tokens: Zkfin2027Token[],
  totalAssetsRaw: string | null,
): { rows: TokenShareRow[]; total: number | null } {
  const tokenSum = tokens.reduce((sum, token) => sum + (resolveTokenValueU(token) ?? 0), 0)
  const total = parseNumericText(totalAssetsRaw) ?? (tokens.length > 0 ? tokenSum : null)
  const denominator = total !== null && total > 0 ? total : null
  return {
    total,
    rows: tokens.map((token) => {
      const value = resolveTokenValueU(token)
      return {
        token: token.token,
        quantity: token.quantity,
        priceU: token.priceU,
        valueU: token.valueU,
        value,
        share: value !== null && denominator !== null ? value / denominator : null,
      }
    }),
  }
}

/** 环形图切片：价值 Top 8 逐项 + 其余正价值合并为「其他」（零值/负值不参与图形）。 */
export function buildTokenChartSlices(
  rows: TokenShareRow[],
  total: number | null,
  topN = TOKEN_CHART_TOP_N,
): TokenChartSlice[] {
  const positiveSum = rows.reduce((sum, row) => sum + Math.max(row.value ?? 0, 0), 0)
  const denominator = total !== null && total > 0 ? total : positiveSum
  if (!(denominator > 0)) return []
  const limit = Math.min(Math.max(1, topN), TOKEN_CHART_COLORS.length)
  const positive = rows
    .filter((row) => (row.value ?? 0) > 0)
    .sort((a, b) => (b.value as number) - (a.value as number))
  const top = positive.slice(0, limit)
  const rest = positive.slice(limit)
  const slices: TokenChartSlice[] = top.map((row, index) => ({
    key: `top-${index}-${row.token}`,
    name: tokenChartLabel(row.token || '—'),
    fullName: tokenDisplayName(row.token || '—'),
    value: row.value as number,
    quantity: row.quantity,
    share: (row.value as number) / denominator,
    color: TOKEN_CHART_COLORS[index],
  }))
  const otherValue = rest.reduce((sum, row) => sum + (row.value ?? 0), 0)
  if (otherValue > 0) {
    slices.push({
      key: 'other',
      name: '其他',
      fullName: `其他 ${rest.length} 个代币`,
      value: otherValue,
      quantity: null,
      share: otherValue / denominator,
      color: OTHER_SLICE_COLOR,
    })
  }
  return slices
}

export function isNegativeBalance(item: Pick<Zkfin2027LiabilityItem, 'kind'>): boolean {
  return item.kind === 'negative_balance'
}

export function liabilityKindLabel(kind: string | null): string {
  if (!kind) return '—'
  return kind === 'negative_balance' ? '负余额' : kind
}

/**
 * 负债拆分：负余额负债 = Σ kind=negative_balance 的 value_u；
 * 配置/债务负债 = liabilities.total_u − 负余额负债（total 缺失时回退其余项合计）。
 */
export function buildLiabilityBreakdown(
  liabilities: Zkfin2027Liabilities,
  fallbackTotalRaw: string | null,
): LiabilityBreakdown {
  let negativeTotal = 0
  let otherSum = 0
  let negativeCount = 0
  let otherCount = 0
  for (const item of liabilities.items) {
    const value = parseNumericText(item.valueU) ?? 0
    if (isNegativeBalance(item)) {
      negativeTotal += value
      negativeCount += 1
    } else {
      otherSum += value
      otherCount += 1
    }
  }
  const total = parseNumericText(liabilities.totalU)
    ?? parseNumericText(fallbackTotalRaw)
    ?? (liabilities.items.length > 0 ? otherSum + negativeTotal : null)
  const otherTotal = total !== null ? total - negativeTotal : otherSum
  const denominator = total !== null && total !== 0 ? total : null
  return {
    total,
    otherTotal,
    negativeTotal,
    otherCount,
    negativeCount,
    otherShare: denominator !== null ? otherTotal / denominator : null,
    negativeShare: denominator !== null ? negativeTotal / denominator : null,
  }
}

/** 按价值下限过滤（默认 <10U 隐藏）；value 缺失的行保留展示，不臆造 0。 */
export function splitRowsByMinValue<T extends { value: number | null }>(
  rows: T[],
  minValue = MIN_TOKEN_VALUE_U,
): { visible: T[]; hiddenCount: number } {
  const visible: T[] = []
  let hiddenCount = 0
  for (const row of rows) {
    if (row.value !== null && row.value < minValue) hiddenCount += 1
    else visible.push(row)
  }
  return { visible, hiddenCount }
}

export interface AccountView {
  key: string
  source: string | null
  venue: string | null
  account: string | null
  address: string | null
  totalU: string | null
  total: number | null
  share: number | null
  tokenRows: TokenShareRow[]
  visibleTokens: TokenShareRow[]
  hiddenTokenCount: number
  tokenChartSlices: TokenChartSlice[]
  tokenChartHiddenCount: number
}

export interface TokenAccountHolding {
  key: string
  label: string
  source: string | null
  venue: string | null
  account: string | null
  address: string | null
  quantity: string | null
  valueU: string | null
  value: number | null
  share: number | null
}

export interface TokenAccountDistribution {
  holdings: TokenAccountHolding[]
  slices: TokenChartSlice[]
  holderCount: number
  total: number | null
}

/**
 * 某代币在各账号的分布：分母为持有该代币账号的 value_u 合计；
 * 环图取正价值账号 Top 7 + 其他，账号明细保留全部命中账号（含零价值）。
 */
export function buildTokenAccountDistribution(
  accounts: Zkfin2027Account[],
  token: string,
  topN = 7,
): TokenAccountDistribution {
  const matched = accounts.flatMap((account, index) => {
    const found = (account.tokens ?? []).find((item) => item.token === token)
    if (!found) return []
    return [{
      key: `${index}-${account.source ?? ''}-${account.venue ?? ''}-${account.account ?? ''}-${account.address ?? ''}`,
      label: accountDisplayName(account),
      source: account.source,
      venue: account.venue,
      account: account.account,
      address: account.address,
      quantity: found.quantity,
      valueU: found.valueU,
      value: resolveTokenValueU(found),
    }]
  })
  const total = matched.reduce((sum, item) => sum + (item.value ?? 0), 0)
  const holdings: TokenAccountHolding[] = matched
    .map((item) => ({
      ...item,
      share: item.value !== null && total !== 0 ? item.value / total : null,
    }))
    .sort((a, b) => {
      if (a.value === null && b.value === null) return 0
      if (a.value === null) return 1
      if (b.value === null) return -1
      return b.value - a.value || a.label.localeCompare(b.label)
    })
  const positive = holdings.filter((item) => (item.value ?? 0) > 0)
  const limit = Math.min(Math.max(1, topN), TOKEN_CHART_COLORS.length)
  const top = positive.slice(0, limit)
  const rest = positive.slice(limit)
  const slices: TokenChartSlice[] = top.map((item, index) => ({
    key: `holding-${index}-${item.key}`,
    name: item.label,
    fullName: item.label,
    value: item.value as number,
    quantity: item.quantity,
    share: (item.value as number) / total,
    color: TOKEN_CHART_COLORS[index],
  }))
  const otherValue = rest.reduce((sum, item) => sum + (item.value ?? 0), 0)
  if (otherValue > 0) {
    slices.push({
      key: 'holding-other',
      name: '其他',
      fullName: `其他 ${rest.length} 个账号`,
      value: otherValue,
      quantity: null,
      share: otherValue / total,
      color: OTHER_SLICE_COLOR,
    })
  }
  return {
    holdings,
    slices,
    holderCount: holdings.length,
    total: matched.length > 0 ? total : null,
  }
}

export interface AccountTokenChart {
  slices: TokenChartSlice[]
  hiddenCount: number
}

/**
 * 账号内代币环形图：仅 ≥10U 且有正价值的代币进入 Top 8 图例；
 * <10U 项计入「已隐藏 N 项」且其正价值合并进「其他」，保证图合计与账号小计一致。
 */
export function buildAccountTokenChart(
  rows: TokenShareRow[],
  totalU: string | null,
  topN = TOKEN_CHART_TOP_N,
): AccountTokenChart {
  const total = parseNumericText(totalU)
  const positive = rows.filter((row) => (row.value ?? 0) > 0)
  const positiveSum = positive.reduce((sum, row) => sum + (row.value as number), 0)
  const denominator = total !== null && total > 0 ? total : positiveSum
  const hiddenCount = rows.filter(
    (row) => row.value !== null && row.value < MIN_TOKEN_VALUE_U,
  ).length
  if (!(denominator > 0)) return { slices: [], hiddenCount }
  const limit = Math.min(Math.max(1, topN), TOKEN_CHART_COLORS.length)
  const eligible = [...positive]
    .filter((row) => (row.value as number) >= MIN_TOKEN_VALUE_U)
    .sort((a, b) => (b.value as number) - (a.value as number))
  const top = eligible.slice(0, limit)
  const topSet = new Set(top)
  const rest = positive.filter((row) => !topSet.has(row))
  const slices: TokenChartSlice[] = top.map((row, index) => ({
    key: `acct-token-${index}-${row.token}`,
    name: tokenChartLabel(row.token || '—'),
    fullName: tokenDisplayName(row.token || '—'),
    value: row.value as number,
    quantity: row.quantity,
    share: (row.value as number) / denominator,
    color: TOKEN_CHART_COLORS[index],
  }))
  const otherValue = rest.reduce((sum, row) => sum + (row.value as number), 0)
  if (otherValue > 0) {
    slices.push({
      key: 'acct-token-other',
      name: '其他',
      fullName: `其他 ${rest.length} 个代币`,
      value: otherValue,
      quantity: null,
      share: otherValue / denominator,
      color: OTHER_SLICE_COLOR,
    })
  }
  return { slices, hiddenCount }
}

export function accountDisplayName(account: Pick<AccountView, 'source' | 'venue' | 'account'>): string {
  const parts = [account.source, account.venue, account.account].filter(Boolean)
  return parts.length > 0 ? parts.join(' / ') : '—'
}

export interface AccountChartSlice {
  key: string
  name: string
  fullName: string
  value: number
  // 账号级聚合无单一代币数量，恒为 null（与 TokenChartSlice 结构对齐供同一图例组件复用）
  quantity: string | null
  share: number
  color: string
}

/** 账号余额占比切片：正余额账号按小计降序 Top 8 + 其余合并「其他」（零余额不参与图形）。 */
export function buildAccountChartSlices(
  views: AccountView[],
  topN = TOKEN_CHART_TOP_N,
): AccountChartSlice[] {
  const positive = views
    .filter((view) => (view.total ?? 0) > 0)
    .sort((a, b) => (b.total as number) - (a.total as number))
  const denominator = positive.reduce((sum, view) => sum + (view.total ?? 0), 0)
  if (!(denominator > 0)) return []
  const limit = Math.min(Math.max(1, topN), TOKEN_CHART_COLORS.length)
  const top = positive.slice(0, limit)
  const rest = positive.slice(limit)
  const slices: AccountChartSlice[] = top.map((view, index) => {
    const name = accountDisplayName(view)
    return {
      key: `acct-${index}-${view.key}`,
      name,
      fullName: name,
      value: view.total as number,
      quantity: null,
      share: (view.total as number) / denominator,
      color: TOKEN_CHART_COLORS[index],
    }
  })
  const otherValue = rest.reduce((sum, view) => sum + (view.total ?? 0), 0)
  if (otherValue > 0) {
    slices.push({
      key: 'acct-other',
      name: '其他',
      fullName: `其他 ${rest.length} 个账号`,
      value: otherValue,
      quantity: null,
      share: otherValue / denominator,
      color: OTHER_SLICE_COLOR,
    })
  }
  return slices
}

/** 分账号视图：账号按 total_u 降序（缺失置后），占比以总资产为分母，账号内代币价值降序并套用 <10U 过滤。 */
export function buildAccountViews(
  accounts: Zkfin2027Account[],
  totalAssetsRaw: string | null = null,
): AccountView[] {
  const totalAssets = parseNumericText(totalAssetsRaw)
  const fallbackSum = accounts.reduce((sum, account) => sum + (parseNumericText(account.totalU) ?? 0), 0)
  const denominator = totalAssets !== null && totalAssets > 0
    ? totalAssets
    : (fallbackSum > 0 ? fallbackSum : null)
  const views = accounts.map((account, index) => {
    const { rows } = buildTokenShareRows(account.tokens, account.totalU)
    const sorted = [...rows].sort((a, b) => {
      if (a.value === null && b.value === null) return 0
      if (a.value === null) return 1
      if (b.value === null) return -1
      return b.value - a.value
    })
    const { visible, hiddenCount } = splitRowsByMinValue(sorted)
    const total = parseNumericText(account.totalU)
    const tokenChart = buildAccountTokenChart(sorted, account.totalU)
    return {
      key: `${index}-${account.source ?? ''}-${account.venue ?? ''}-${account.account ?? ''}-${account.address ?? ''}`,
      source: account.source,
      venue: account.venue,
      account: account.account,
      address: account.address,
      totalU: account.totalU,
      total,
      share: total !== null && denominator !== null ? total / denominator : null,
      tokenRows: sorted,
      visibleTokens: visible,
      hiddenTokenCount: hiddenCount,
      tokenChartSlices: tokenChart.slices,
      tokenChartHiddenCount: tokenChart.hiddenCount,
      order: index,
    }
  })
  return views
    .sort((a, b) => {
      if (a.total === null && b.total === null) return a.order - b.order
      if (a.total === null) return 1
      if (b.total === null) return -1
      return b.total - a.total || a.order - b.order
    })
    .map((item) => {
      const { order: _order, ...view } = item
      return view
    })
}

export interface QuantityChange {
  current: number | null
  previous: number | null
  delta: number | null
  pct: number | null
}

export function computeQuantityChange(
  currentRaw: string | null,
  previousRaw: string | null,
): QuantityChange {
  const current = parseNumericText(currentRaw)
  const previous = parseNumericText(previousRaw)
  if (current === null || previous === null) {
    return { current, previous, delta: null, pct: null }
  }
  const delta = current - previous
  const pct = previous !== 0 ? delta / previous : null
  return { current, previous, delta, pct }
}

export interface TokenYesterdayChange {
  delta: number | null
  pct: number | null
}

/**
 * 分代币昨日余额变化：用昨日持仓数量与当前数量对比。
 * 无昨日报告时不产生条目；昨日报告缺少该代币时不算变动，保持占位。
 */
export function buildTokenYesterdayChanges(
  rows: TokenShareRow[],
  previousTokens: Zkfin2027Token[] | null,
): Map<string, TokenYesterdayChange> {
  const changes = new Map<string, TokenYesterdayChange>()
  if (!previousTokens) return changes
  const previousQuantity = new Map(previousTokens.map((item) => [item.token, item.quantity]))
  for (const row of rows) {
    if (!previousQuantity.has(row.token)) continue
    const change = computeQuantityChange(row.quantity, previousQuantity.get(row.token) ?? null)
    changes.set(row.token, { delta: change.delta, pct: change.pct })
  }
  return changes
}

const quantityFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 8 })

/** 数量/价格等原始十进制文本展示：千分位 + 最多 8 位小数；极小值取整为 0 时回退原文避免丢失精度。 */
export function formatDecimalText(raw: string | null | undefined): string {
  if (raw === null || raw === undefined || raw === '') return '—'
  const value = parseNumericText(raw)
  if (value === null) return raw
  const formatted = quantityFormatter.format(value)
  return formatted === '0' && value !== 0 ? raw : formatted
}

export function formatQuantityValue(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return quantityFormatter.format(value)
}

export function formatQuantitySigned(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${value > 0 ? '+' : ''}${quantityFormatter.format(value)}`
}

export interface TokenHistoryDetail {
  token: string
  availableDays: number
  limitedHistory: boolean
  previousDate: string | null
  previousChange: QuantityChange
  previousValueChange: number | null
  earliestDate: string | null
  windowChange: QuantityChange
}

function findToken(report: Zkfin2027Report | undefined | null, token: string): Zkfin2027Token | null {
  if (!report) return null
  return report.totals.tokens.find((item) => item.token === token) ?? null
}

/** 某代币的昨日（上一可用日）与近 7 日（窗口最早可用日）余额变化。 */
export function buildTokenHistoryDetail(params: {
  token: string
  currentReport: Zkfin2027Report
  reportsByDate: Record<string, Zkfin2027Report>
  validDates: string[]
}): TokenHistoryDetail {
  const validDates = [...params.validDates].sort()
  const currentDate = validDates.at(-1) ?? null
  const currentToken = findToken(params.currentReport, params.token)
  const currentQty = currentToken?.quantity ?? null
  const currentValue = parseNumericText(currentToken?.valueU ?? null)

  const earlier = currentDate ? validDates.filter((date) => date < currentDate) : []
  const previousDate = earlier.at(-1) ?? null
  const previousToken = previousDate ? findToken(params.reportsByDate[previousDate], params.token) : null
  const previousChange = computeQuantityChange(currentQty, previousToken?.quantity ?? null)
  const previousValue = parseNumericText(previousToken?.valueU ?? null)
  const previousValueChange = currentValue !== null && previousValue !== null
    ? currentValue - previousValue
    : null

  const earliestDate = validDates.length > 1 ? validDates[0] : null
  const earliestToken = earliestDate ? findToken(params.reportsByDate[earliestDate], params.token) : null
  const windowChange = computeQuantityChange(currentQty, earliestToken?.quantity ?? null)

  return {
    token: params.token,
    availableDays: validDates.length,
    limitedHistory: validDates.length < HISTORY_WINDOW_DAYS,
    previousDate,
    previousChange,
    previousValueChange,
    earliestDate,
    windowChange,
  }
}
