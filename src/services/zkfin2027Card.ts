import type { DashboardCard } from '@/services/dailyDashboard'
import { zkfin2027Repository } from '@/data/repository/zkfin2027Repository'
import type { Zkfin2027Report } from '@/models/zkfin2027'
import { mapWithConcurrency } from '@/utils/concurrency'
import { parseZkfinDateParam, recentIsoDates, shiftIsoDate } from '@/utils/isoDate'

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
  /** W60 起不再回退 latest，恒为 false；保留字段兼容 CardShell 模板 */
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
  /** 截至显示日期、最多 30 个连续日历日（升序），缺日跳过 */
  trend: Zkfin2027TrendPoint[]
}

export type Zkfin2027CardRepository = Pick<typeof zkfin2027Repository, 'getReport'>

/** 首页日期 YYYYMMDD 或 YYYY-MM-DD → YYYY-MM-DD；非法或伪造日期返回空串。 */
export function toIsoHomeDate(day: string): string {
  return parseZkfinDateParam(day)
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

/**
 * 首页 zkfin2027 卡片（W60：无 index.json）。
 *
 * 直接读取所选日期的 report.json；该日无数据即空态，不回退最近有数据日期。
 * 趋势与日变动按连续日历日窗口取数，缺日自然跳过。
 */
export async function loadZkfin2027Card(
  day: string,
  repository: Zkfin2027CardRepository = zkfin2027Repository,
): Promise<DashboardCard<Zkfin2027CardData>> {
  const requestedDate = toIsoHomeDate(day)
  if (!requestedDate) return emptyCard('')
  try {
    const reportResult = await repository.getReport(requestedDate)
    if (reportResult.status === 'error') {
      throw new Error(`zkfin2027 报告读取失败：${requestedDate}`)
    }
    if (reportResult.status === 'missing' || !reportResult.value) {
      return emptyCard(requestedDate)
    }
    const report = reportResult.value
    const displayDate = report.header.date ?? requestedDate
    const trendDates = recentIsoDates(displayDate, 30)
    const previousDate = shiftIsoDate(displayDate, -1)

    const reports = new Map<string, Zkfin2027Report>([[requestedDate, report]])
    const extraDates = trendDates.filter((date) => date !== requestedDate)
    const fetched = await mapWithConcurrency(extraDates, 6, async (date) => ({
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
        fallback: false,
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
