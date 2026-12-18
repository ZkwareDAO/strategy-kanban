import type {
  ZkfinCurrencyBreakdown,
  ZkfinDailyRow,
  ZkfinMetricKey,
  ZkfinPortfolio,
  ZkfinSummary,
  ZkfinRangeKey,
} from '@/models/zkfin'

export interface ZkfinRangeChange {
  amount: number | null
  pct: number | null
  baseDate: string
}

const DAY_MS = 86400000

function timestamp(date: string): number {
  return Date.parse(`${date}T00:00:00Z`)
}

function metricValue(row: ZkfinDailyRow, metric: ZkfinMetricKey): number | null {
  if (metric === 'totalAssets') return row.totalAssets
  if (metric === 'netAssets') return row.netAssets
  return row.totalDebts
}

function sortRows(rows: ZkfinDailyRow[]): ZkfinDailyRow[] {
  return [...rows].sort((a, b) => a.date.localeCompare(b.date))
}

export function computeRangeChange(
  rows: ZkfinDailyRow[],
  currentDate: string,
  range: 7 | 30 | 90 | 'ytd',
  metric: ZkfinMetricKey,
): ZkfinRangeChange | null {
  const sorted = sortRows(rows)
  const current = sorted.find((row) => row.date === currentDate)
  const currentValue = current ? metricValue(current, metric) : null
  if (currentValue === null) return null

  let candidates: ZkfinDailyRow[]
  if (range === 'ytd') {
    const year = Number(currentDate.slice(0, 4))
    const start = `${year}-01-01`
    candidates = sorted.filter((row) => row.date < start && row.date < currentDate)
  } else {
    const target = new Date(timestamp(currentDate) - range * DAY_MS).toISOString().slice(0, 10)
    candidates = sorted.filter((row) => row.date <= target && row.date < currentDate)
  }
  const base = candidates.at(-1)
  if (!base) return null
  const baseValue = metricValue(base, metric)
  if (baseValue === null) return null

  return {
    amount: currentValue - baseValue,
    pct: baseValue === 0 ? null : (currentValue - baseValue) / Math.abs(baseValue),
    baseDate: base.date,
  }
}

/** 生产侧 summary.changes 优先；缺失时才由 daily_summary 的可用日计算。 */
export function resolveRangeChange(
  rows: ZkfinDailyRow[],
  currentDate: string,
  range: Exclude<ZkfinRangeKey, '1d'>,
  metric: ZkfinMetricKey,
  summary: ZkfinSummary | null,
): ZkfinRangeChange | null {
  const structured = summary?.changes[range]?.[metric]
  if (structured && (structured.amount !== null || structured.pct !== null)) {
    return { amount: structured.amount, pct: structured.pct, baseDate: '' }
  }
  if (range === 'ytd') return computeRangeChange(rows, currentDate, 'ytd', metric)
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90
  return computeRangeChange(rows, currentDate, days, metric)
}

export function filterTrendRows(
  rows: ZkfinDailyRow[],
  currentDate: string,
  days: 7 | 30 | 90 | 365,
): ZkfinDailyRow[] {
  const target = new Date(timestamp(currentDate) - days * DAY_MS).toISOString().slice(0, 10)
  return sortRows(rows).filter((row) => row.date >= target && row.date <= currentDate)
}

const CURRENCY_FALLBACK: Array<{ currency: string; key: keyof ZkfinDailyRow }> = [
  { currency: 'btc', key: 'btcValue' },
  { currency: 'eth', key: 'ethValue' },
  { currency: 'fil', key: 'filValue' },
  { currency: 'usdt', key: 'usdtValue' },
  { currency: 'fiat', key: 'fiatValue' },
  { currency: 'other', key: 'otherValue' },
]

export function buildCurrencyBreakdown(
  summary: ZkfinSummary | null,
  row: ZkfinDailyRow | null,
): ZkfinCurrencyBreakdown[] {
  const source = summary?.currencyBreakdown.length
    ? summary.currencyBreakdown
    : CURRENCY_FALLBACK.flatMap(({ currency, key }) => {
      const value = row?.[key]
      if (typeof value !== 'number') return []
      return [{ currency, valueUsdt: value, ratio: null, change1dPct: null }]
    })
  const totalValue = source.reduce((sum, item) => sum + (item.valueUsdt ?? 0), 0)
  return source.map((item) => ({
    ...item,
    ratio: item.ratio ?? (totalValue > 0 && item.valueUsdt !== null
      ? item.valueUsdt / totalValue
      : null),
  }))
}

export interface PortfolioGroup {
  portfolio: string
  parentPortfolio: string
  value: number | null
  previousValue: number | null
  change: number | null
  changePct: number | null
}

export function aggregatePortfolios(
  current: ZkfinPortfolio[],
  previous: ZkfinPortfolio[],
): PortfolioGroup[] {
  const group = (rows: ZkfinPortfolio[]) => {
    const map = new Map<string, { portfolio: string; parentPortfolio: string; value: number | null }>()
    for (const row of rows) {
      const key = `${row.portfolio}|${row.parentPortfolio}`
      const existing = map.get(key)
      if (!existing) {
        map.set(key, {
          portfolio: row.portfolio,
          parentPortfolio: row.parentPortfolio,
          value: row.valueOfUsdt === null ? null : row.valueOfUsdt,
        })
      } else if (row.valueOfUsdt !== null) {
        existing.value = (existing.value ?? 0) + row.valueOfUsdt
      }
    }
    return map
  }

  const currentMap = group(current)
  const previousMap = group(previous)
  return [...currentMap.values()].map((item) => {
    const before = previousMap.get(`${item.portfolio}|${item.parentPortfolio}`)?.value ?? null
    const change = item.value !== null && before !== null ? item.value - before : null
    return {
      ...item,
      previousValue: before,
      change,
      changePct: change !== null && before !== null && before !== 0 ? change / Math.abs(before) : null,
    }
  }).sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity))
}

export function compactToIso(day: string): string {
  return /^\d{8}$/.test(day)
    ? `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`
    : day
}

export function isoToCompact(date: string): string {
  return date.replace(/-/g, '')
}
