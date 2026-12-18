const amountFormatter = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const pnlFormatter = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
})

export function formatAmount(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? amountFormatter.format(value) : '—'
}

export function formatPnl(value: number | null | undefined, signed = false): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const formatted = pnlFormatter.format(Math.abs(value))
  if (value > 0) return signed ? `+${formatted}` : formatted
  if (value < 0) return `-${formatted}`
  return '0.00'
}

export function formatSignedAmount(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  if (value > 0) return `+${formatAmount(value)}`
  return formatAmount(value)
}

/**
 * 比率字段使用小数契约：0.0164 => +1.64%。
 * zkfin pnl_pct 已于 2026-12-18 拍板为比率小数（0.05 = 5%），不要按百分数解析。
 */
export function formatPct(value: number | null | undefined, signed = false): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const prefix = signed && value > 0 ? '+' : ''
  return `${prefix}${(value * 100).toFixed(2)}%`
}

export function trendClass(value: number | null | undefined): 'positive' | 'negative' | 'neutral' {
  if (!value) return 'neutral'
  return value > 0 ? 'positive' : 'negative'
}

export function compactToIsoDate(day: string): string {
  return /^\d{8}$/.test(day)
    ? `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`
    : day
}
