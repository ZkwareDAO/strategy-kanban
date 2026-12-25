import type { DashboardCard } from '@/services/dailyDashboard'
import { zkfin2027Repository } from '@/data/repository/zkfin2027Repository'
import type { Zkfin2027Index, Zkfin2027Report } from '@/models/zkfin2027'
import { mapWithConcurrency } from '@/utils/concurrency'

export interface Zkfin2027TrendPoint {
  date: string
  /** report.json totals.net_assets_u；报告存在但字段缺失/null 时为 null（不编造 0） */
  value: number | null
}

export interface Zkfin2027CardData {
  /** false 表示索引/报告缺失，卡片显示空态占位 */
  available: boolean
  /** 实际展示的报告日期 YYYY-MM-DD */
  displayDate: string | null
  /** 首页当前选中日期 YYYY-MM-DD */
  requestedDate: string
  /** 选中日期不在 index.json 中，已回退到 index.latest */
  fallback: boolean
  dataTimepoint: string | null
  totalAssetsU: string | null
  totalLiabilitiesU: string | null
  netAssetsU: string | null
  liabilitiesPending: boolean
  unpricedCount: number
  /** 所显日期净资产 − 前一可用日期净资产（U） */
  netAssetsChangeU: number | null
  /** 日变动比率（小数契约，0.05 = 5%）；前一可用日缺失/为 0 时为 null */
  netAssetsChangePct: number | null
  /** 截至显示日期、最多 30 个可用日的净资产序列（按日期升序） */
  trend: Zkfin2027TrendPoint[]
}

export type Zkfin2027CardRepository = Pick<typeof zkfin2027Repository, 'getIndex' | 'getReport'>

/** 首页日期 YYYYMMDD 或 YYYY-MM-DD → YYYY-MM-DD；非法返回空串。 */
export function toIsoHomeDate(day: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day
  if (/^\d{8}$/.test(day)) return `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`
  return ''
}

export function resolveZkfin2027Date(
  requestedIso: string,
  index: Zkfin2027Index,
): { date: string; fallback: boolean } | null {
  const fallbackDate = index.latest || ([...index.dates].sort().at(-1) ?? '')
  if (!fallbackDate) return null
  if (requestedIso && index.dates.includes(requestedIso)) {
    return { date: requestedIso, fallback: false }
  }
  return { date: fallbackDate, fallback: true }
}

/** 截至 displayDate 的最近 30 个可用日期（升序），用于净资产折线。 */
export function selectZkfin2027TrendDates(dates: string[], displayDate: string): string[] {
  return [...dates].sort().filter((date) => date <= displayDate).slice(-30)
}

function numericOrNull(value: string | null): number | null {
  if (value === null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function emptyCard(requestedDate: string): DashboardCard<Zkfin2027CardData> {
  // hasData=true 让 CardShell 渲染自定义空态占位，而不是整卡消失
  return {
    status: 'ready',
    hasData: true,
    data: {
      available: false,
      displayDate: null,
      requestedDate,
      fallback: false,
      dataTimepoint: null,
      totalAssetsU: null,
      totalLiabilitiesU: null,
      netAssetsU: null,
      liabilitiesPending: false,
      unpricedCount: 0,
      netAssetsChangeU: null,
      netAssetsChangePct: null,
      trend: [],
    },
  }
}

function errorCard(reason: unknown): DashboardCard<Zkfin2027CardData> {
  return {
    status: 'error',
    hasData: false,
    data: null,
    error: reason instanceof Error ? reason.message : 'zkfin2027 数据读取失败',
  }
}

async function readReport(
  repository: Zkfin2027CardRepository,
  date: string,
): Promise<Zkfin2027Report | null> {
  try {
    const result = await repository.getReport(date)
    return result.status === 'ok' ? result.value : null
  } catch {
    return null
  }
}

export async function loadZkfin2027Card(
  day: string,
  repository: Zkfin2027CardRepository = zkfin2027Repository,
): Promise<DashboardCard<Zkfin2027CardData>> {
  const requestedDate = toIsoHomeDate(day)
  if (!requestedDate) return emptyCard('')
  try {
    const indexResult = await repository.getIndex()
    if (indexResult.status === 'error') {
      throw new Error('zkfin2027 索引读取失败')
    }
    if (indexResult.status === 'missing' || !indexResult.value) {
      return emptyCard(requestedDate)
    }
    const resolved = resolveZkfin2027Date(requestedDate, indexResult.value)
    if (!resolved) return emptyCard(requestedDate)

    const reportResult = await repository.getReport(resolved.date)
    if (reportResult.status === 'error') {
      throw new Error(`zkfin2027 报告读取失败：${resolved.date}`)
    }
    if (reportResult.status === 'missing' || !reportResult.value) {
      return emptyCard(requestedDate)
    }
    const report = reportResult.value
    const displayDate = report.header.date ?? resolved.date
    const ascendingDates = [...indexResult.value.dates].sort()
    const trendDates = selectZkfin2027TrendDates(ascendingDates, displayDate)
    const previousDate = ascendingDates.filter((date) => date < displayDate).at(-1) ?? null

    const reports = new Map<string, Zkfin2027Report>([[resolved.date, report]])
    const extraDates = new Set(trendDates.filter((date) => date !== resolved.date))
    if (previousDate && !reports.has(previousDate)) extraDates.add(previousDate)
    const fetched = await mapWithConcurrency([...extraDates], 6, async (date) => ({
      date,
      report: await readReport(repository, date),
    }))
    for (const item of fetched) {
      if (item.report) reports.set(item.date, item.report)
    }

    // 缺日/404/读取失败的日期直接跳过；报告存在但净资产为空则保留 null 断点，不编造 0
    const trend: Zkfin2027TrendPoint[] = []
    for (const date of trendDates) {
      const trendReport = reports.get(date)
      if (!trendReport) continue
      trend.push({ date, value: numericOrNull(trendReport.totals.netAssetsU) })
    }

    const displayNet = numericOrNull(report.totals.netAssetsU)
    const previousReport = previousDate ? reports.get(previousDate) : null
    const previousNet = previousReport ? numericOrNull(previousReport.totals.netAssetsU) : null
    const netAssetsChangeU = displayNet !== null && previousNet !== null
      ? displayNet - previousNet
      : null
    const netAssetsChangePct = netAssetsChangeU !== null && previousNet !== null && previousNet !== 0
      ? netAssetsChangeU / previousNet
      : null

    return {
      status: 'ready',
      hasData: true,
      data: {
        available: true,
        displayDate,
        requestedDate,
        fallback: resolved.fallback,
        dataTimepoint: report.header.dataTimepoint,
        totalAssetsU: report.totals.totalAssetsU,
        totalLiabilitiesU: report.totals.totalLiabilitiesU,
        netAssetsU: report.totals.netAssetsU,
        liabilitiesPending: report.totals.liabilitiesPending,
        unpricedCount: report.totals.unpriced.length,
        netAssetsChangeU,
        netAssetsChangePct,
        trend,
      },
    }
  } catch (reason) {
    return errorCard(reason)
  }
}
