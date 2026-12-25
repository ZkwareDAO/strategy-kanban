import type {
  Zkfin2027Liabilities,
  Zkfin2027LiabilityItem,
  Zkfin2027Token,
} from '@/models/zkfin2027'
import { formatAmount } from '@/utils/numberFormat'

export const TOKEN_CHART_TOP_N = 8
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

/**
 * 分代币价值与占比。占比统一以总资产为分母（合计行占比 100%）；
 * 总资产缺失时回退代币价值合计，避免编造。
 */
export function buildTokenShareRows(
  tokens: Zkfin2027Token[],
  totalAssetsRaw: string | null,
): { rows: TokenShareRow[]; total: number | null } {
  const tokenSum = tokens.reduce((sum, token) => sum + (parseNumericText(token.valueU) ?? 0), 0)
  const total = parseNumericText(totalAssetsRaw) ?? (tokens.length > 0 ? tokenSum : null)
  const denominator = total !== null && total > 0 ? total : null
  return {
    total,
    rows: tokens.map((token) => {
      const value = parseNumericText(token.valueU)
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
    name: shortTokenName(row.token || '—'),
    fullName: row.token || '—',
    value: row.value as number,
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
