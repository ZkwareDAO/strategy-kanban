import type { BacktestRunRow, CatalogDay, ManifestEntryV2 } from '@/models/dataset'
import type { OrderPosition } from '@/models/performance'
import type {
  ZkfinAnalysis,
  ZkfinDailyRow,
  ZkfinPortfolio,
  ZkfinRiskWarning,
  ZkfinSummary,
} from '@/models/zkfin'
import { dataRepository } from '@/data'
import { datasourceConfig } from '@/data/config'
import type { TextFetchResult } from '@/data/http'
import { zkfinRepository } from '@/data/repository/zkfinRepository'
import { toOrderPosition } from './livePerformance'
import { mapWithConcurrency } from '@/utils/concurrency'
import { groupBacktestRuns, type BacktestRunGroupRow } from './backtestRuns'
import { splitRealizedAndOpen } from '@/utils/positionSplit'
import { compactToIso } from './catalog'
import { aggregatePortfolios, isoToCompact } from './zkfinDashboard'

export interface DashboardDependencies {
  getManifest(day: string): Promise<ManifestEntryV2[]>
  loadOrders(day: string, strategies: string[]): Promise<OrderPosition[]>
  getDayRuns(day: string, options: { source?: string; latestOnly?: boolean }): Promise<BacktestRunRow[]>
  getDiscoveryRuns(options: { source?: string; latestOnly?: boolean }): Promise<BacktestRunRow[]>
  getZkfinDaily(): Promise<ZkfinDailyRow[]>
  /** legacy 当日 asset-report；未注入时回退 daily_summary */
  getZkfinAsset?(day: string): Promise<ZkfinDailyRow | null>
  /** legacy 按数据日期取当日资产：仅报告日期 == 所选日才算当日数据 */
  getZkfinAssetForDate?(day: string): Promise<ZkfinDailyRow | null>
  /** legacy zkfin 最新资产数据日（YYYYMMDD） */
  getZkfinLatestDay?(): Promise<string>
  /** legacy 按所选日期向前读取必要趋势区间 */
  getZkfinRange?(day: string, days: 7 | 30 | 90): Promise<ZkfinDailyRow[]>
  /** legacy 组合持仓；用于由两期数据计算组合异动 */
  getZkfinPortfolios?(day: string): Promise<ZkfinPortfolio[]>
  getZkfinSummary(day: string): Promise<ZkfinSummary | null>
  getZkfinAnalysis(day: string): Promise<ZkfinAnalysis | null>
  getZkfinRisks(day: string): Promise<ZkfinRiskWarning[]>
  getStrategyCatalog(): Promise<CatalogDay[]>
  getZkfinCatalog(): Promise<Array<{ day: string }>>
}

export const defaultDashboardDependencies: DashboardDependencies = {
  getManifest: (day) => dataRepository.getDayManifestStrict(day),
  loadOrders: async (day, strategies) => {
    const chunks = await mapWithConcurrency(strategies, 6, (strategy) =>
      dataRepository.getLivePositionsStrict(day, strategy),
    )
    return chunks.flat().map(toOrderPosition)
  },
  getDayRuns: (day, options) => dataRepository.getDayRunsStrict(day, options),
  getDiscoveryRuns: (options) => dataRepository.getDiscoveryRunsStrict(options),
  getZkfinDaily: () => zkfinRepository.getDailySummaries(),
  // D 卡只展示核心三项，不依赖 total-assets 币种文件，避免其故障拖垮整张卡。
  getZkfinAsset: (day) => zkfinRepository.getAssetReport(day, { withCurrency: false }),
  getZkfinAssetForDate: (day) => zkfinRepository.getAssetForDataDate(day),
  getZkfinLatestDay: () => zkfinRepository.getLatestAvailableDataDay(),
  getZkfinRange: (day, days) => zkfinRepository.getAssetRange(day, days),
  getZkfinPortfolios: (day) => zkfinRepository.getPortfolios(day),
  getZkfinSummary: (day) => zkfinRepository.getSummary(day),
  getZkfinAnalysis: (day) => zkfinRepository.getAnalysis(day),
  getZkfinRisks: (day) => zkfinRepository.getRiskWarnings(day),
  getStrategyCatalog: () => dataRepository.getCatalog(),
  getZkfinCatalog: () => zkfinRepository.getCatalog(),
}

export interface DashboardCard<T> {
  status: 'loading' | 'ready' | 'error'
  hasData: boolean
  data: T | null
  error?: string
}

function ready<T>(data: T | null, hasData: boolean): DashboardCard<T> {
  return { status: 'ready', hasData, data }
}

function error<T>(reason: unknown): DashboardCard<T> {
  return {
    status: 'error',
    hasData: false,
    data: null,
    error: reason instanceof Error ? reason.message : '数据读取失败',
  }
}

export interface StrategyCardRow {
  strategy: string
  totalPnl: number
  winRate: number
  trades: number
  openPositions: number
  floatingPnl: number
}

export interface StrategyCardData {
  strategies: number
  totalPnl: number
  closedTrades: number
  winningTrades: number
  losingTrades: number
  winRate: number
  openPositions: number
  floatingPnl: number
  rows: StrategyCardRow[]
}

export async function loadStrategyCard(
  day: string,
  deps = defaultDashboardDependencies,
): Promise<DashboardCard<StrategyCardData>> {
  const manifest = await deps.getManifest(day)
  const strategies = [...new Set(manifest.filter((row) => row.hasLive).map((row) => row.strategy))]
  if (strategies.length === 0) return ready<StrategyCardData>(null, false)

  const positions = await deps.loadOrders(day, strategies)
  const { realized, open } = splitRealizedAndOpen(positions)
  const rows = new Map<string, StrategyCardRow>()
  const bucket = (strategy: string): StrategyCardRow => {
    let row = rows.get(strategy)
    if (!row) {
      row = { strategy, totalPnl: 0, winRate: 0, trades: 0, openPositions: 0, floatingPnl: 0 }
      rows.set(strategy, row)
    }
    return row
  }

  let totalPnl = 0
  let winningTrades = 0
  let losingTrades = 0
  for (const position of realized) {
    const row = bucket(position.strategy_name)
    row.trades += 1
    row.totalPnl += position.pnl_value
    totalPnl += position.pnl_value
    if (position.pnl_value > 0) {
      winningTrades += 1
      row.winRate += 1
    } else if (position.pnl_value < 0) {
      losingTrades += 1
    }
  }
  let floatingPnl = 0
  for (const position of open) {
    const row = bucket(position.strategy_name)
    row.openPositions += 1
    row.floatingPnl += position.pnl_value
    floatingPnl += position.pnl_value
  }
  for (const row of rows.values()) row.winRate = row.trades > 0 ? row.winRate / row.trades : 0

  return ready({
    strategies: strategies.length,
    totalPnl,
    closedTrades: realized.length,
    winningTrades,
    losingTrades,
    winRate: realized.length > 0 ? winningTrades / realized.length : 0,
    openPositions: open.length,
    floatingPnl,
    rows: [...rows.values()].sort((a, b) => b.totalPnl - a.totalPnl).slice(0, 5),
  }, true)
}

export interface ReplayCardData {
  strategies: number
  batches: number
  symbols: number
  averageRoe: number | null
  bestRoe: number | null
  signals: number
  emptyStrategies: number
  groups: BacktestRunGroupRow[]
}

function roeSummary(groups: BacktestRunGroupRow[]) {
  const averages = groups.map((group) => group.avg_roe).filter(Number.isFinite)
  const bestValues = groups.map((group) => group.best_roe).filter(Number.isFinite)
  return {
    averageRoe: averages.length
      ? averages.reduce((sum, value) => sum + value, 0) / averages.length
      : null,
    bestRoe: bestValues.length ? Math.max(...bestValues) : null,
  }
}

export async function loadReplayCard(
  day: string,
  deps = defaultDashboardDependencies,
): Promise<DashboardCard<ReplayCardData>> {
  const rows = (await deps.getDayRuns(day, { source: 'replay', latestOnly: true }))
    .filter((row) => row.source === 'replay' && row.isLatest)
  if (rows.length === 0) return ready<ReplayCardData>(null, false)
  const groups = groupBacktestRuns(rows)
  const allGroups = groupBacktestRuns(rows, { includeEmpty: true })
  const visibleStrategies = new Set(groups.map((group) => group.strategy))
  const visibleSymbols = new Set(groups.flatMap((group) => group.symbols))
  return ready({
    strategies: visibleStrategies.size,
    batches: groups.length,
    symbols: visibleSymbols.size,
    ...roeSummary(groups),
    signals: rows.reduce((sum, row) => sum + row.signalsProcessed, 0),
    emptyStrategies: allGroups.length - groups.length,
    groups: groups.slice(0, 5),
  }, true)
}

export async function loadDiscoveryCard(
  day: string,
  deps = defaultDashboardDependencies,
): Promise<DashboardCard<ReplayCardData>> {
  const all = await deps.getDiscoveryRuns({ source: 'discovery', latestOnly: true })
  const compactDay = day.replace(/-/g, '')
  let rows = all.filter((row) =>
    row.isLatest && (row.runDay || row.day || '').replace(/-/g, '') === compactDay,
  )
  if (rows.length === 0) {
    rows = (await deps.getDayRuns(day, { source: 'discovery', latestOnly: true }))
      .filter((row) => row.source === 'discovery' && row.isLatest)
  }
  if (rows.length === 0) return ready<ReplayCardData>(null, false)
  const groups = groupBacktestRuns(rows, { groupBy: 'runDay' })
  return ready({
    strategies: new Set(rows.map((row) => row.strategy)).size,
    batches: groups.length,
    symbols: new Set(rows.map((row) => row.symbol)).size,
    ...roeSummary(groups),
    signals: rows.reduce((sum, row) => sum + row.signalsProcessed, 0),
    emptyStrategies: 0,
    groups: groups.slice(0, 5),
  }, true)
}

export interface ZkfinCardData extends ZkfinDailyRow {
  trend: number[]
  movers: ZkfinSummary['portfolioMovers']
  summary: ZkfinSummary | null
  analysis: ZkfinAnalysis | null
  risks: ZkfinRiskWarning[]
  /** 风险读取失败时展示 — 与错误提示，不伪装成 0 条 */
  risksError?: string
}

export async function loadZkfinCard(
  day: string,
  deps = defaultDashboardDependencies,
): Promise<DashboardCard<ZkfinCardData>> {
  if (!datasourceConfig.features.zkfin) return ready<ZkfinCardData>(null, false)
  const isoDay = /^\d{8}$/.test(day) ? compactToIso(day) : day
  const legacy = datasourceConfig.data.zkfinSource === 'legacy-markdown'
  const all = legacy ? [] : await deps.getZkfinDaily()
  let row: ZkfinDailyRow | null
  if (legacy) {
    // 新依赖按数据日期取资产；旧依赖仅供未迁移测试注入，生产走 getZkfinAssetForDate。
    const fetchAsset = deps.getZkfinAssetForDate ?? deps.getZkfinAsset
    row = fetchAsset ? await fetchAsset(day) : null
    // 报告数据日期必须等于所选日；不一致视为当日无数据，不能拿旧资产冒充。
    if (row && row.date.replace(/-/g, '') !== day.replace(/-/g, '')) row = null
  } else {
    row = all.find((item) => item.date === isoDay) ?? null
  }
  if (!row || [row.totalAssets, row.netAssets, row.totalDebts].every((value) => value === null)) {
    return ready<ZkfinCardData>(null, false)
  }
  // legacy 资产可能由更晚目录承载（dir 19 报告 12-18），后续趋势/风险/持仓按承载目录读。
  const effectiveDay = legacy ? (row.sourceDay ?? day) : day
  const [summaryResult, analysisResult, risksResult, rangeResult] = await Promise.allSettled([
    deps.getZkfinSummary(effectiveDay),
    deps.getZkfinAnalysis(effectiveDay),
    deps.getZkfinRisks(effectiveDay),
    legacy && deps.getZkfinRange ? deps.getZkfinRange(effectiveDay, 30) : Promise.resolve([]),
  ])
  const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : null
  const analysis = analysisResult.status === 'fulfilled' ? analysisResult.value : null
  const risks = risksResult.status === 'fulfilled' ? risksResult.value : []
  const risksError = risksResult.status === 'rejected'
    ? (risksResult.reason instanceof Error ? risksResult.reason.message : '风险数据读取失败')
    : undefined
  const rangeRows = rangeResult.status === 'fulfilled' ? rangeResult.value : []
  // 区间内同一业务日期可能来自多个目录，repository 已按日期保留较晚快照。
  const currentPoint = legacy ? rangeRows.find((item) => item.date === row.date) ?? null : null
  const trend = legacy
    ? (rangeRows.length > 0
      ? rangeRows
        .filter((item) => item.netAssets !== null)
        .slice(-30)
        .map((item) => item.netAssets as number)
      : (row.netAssets === null ? [] : [row.netAssets]))
    : all
      .filter((item) => item.date <= isoDay && item.netAssets !== null)
      .slice(-30)
      .map((item) => item.netAssets as number)
  let movers = summary?.portfolioMovers ?? []
  if (legacy && deps.getZkfinPortfolios) {
    const previousPoint = rangeRows.filter((item) => item.date < row.date).at(-1)
    if (previousPoint) {
      const previousDay = previousPoint.sourceDay ?? isoToCompact(previousPoint.date)
      const [currentPortfolios, previousPortfolios] = await Promise.allSettled([
        deps.getZkfinPortfolios(effectiveDay),
        deps.getZkfinPortfolios(previousDay),
      ])
      if (currentPortfolios.status === 'fulfilled' && previousPortfolios.status === 'fulfilled') {
        movers = aggregatePortfolios(currentPortfolios.value, previousPortfolios.value)
          .filter((group) => group.change !== null && group.change !== 0)
          .sort((a, b) => Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0)
            || Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0))
          .map((group) => ({
            portfolio: group.portfolio,
            valueUsdt: group.value,
            change1dUsdt: group.change,
            change1dPct: group.changePct,
          }))
      }
    }
  }
  const oneDay = summary?.changes['1d']
  const valueOrSummary = (value: number | null | undefined, fallback: number | null | undefined) =>
    value ?? fallback ?? null

  return ready({
    ...row,
    totalAssets: valueOrSummary(row.totalAssets, summary?.totalAssets),
    netAssets: valueOrSummary(row.netAssets, summary?.netAssets),
    totalDebts: valueOrSummary(row.totalDebts, summary?.totalDebts),
    totalAssetsChange: valueOrSummary(
      row.totalAssetsChange ?? currentPoint?.totalAssetsChange,
      oneDay?.totalAssets?.amount,
    ),
    totalAssetsChangePct: valueOrSummary(
      row.totalAssetsChangePct ?? currentPoint?.totalAssetsChangePct,
      oneDay?.totalAssets?.pct,
    ),
    netAssetsChange: valueOrSummary(
      row.netAssetsChange ?? currentPoint?.netAssetsChange,
      oneDay?.netAssets?.amount,
    ),
    netAssetsChangePct: valueOrSummary(
      row.netAssetsChangePct ?? currentPoint?.netAssetsChangePct,
      oneDay?.netAssets?.pct,
    ),
    totalDebtsChange: valueOrSummary(
      row.totalDebtsChange ?? currentPoint?.totalDebtsChange,
      oneDay?.totalDebts?.amount,
    ),
    totalDebtsChangePct: valueOrSummary(
      row.totalDebtsChangePct ?? currentPoint?.totalDebtsChangePct,
      oneDay?.totalDebts?.pct,
    ),
    riskCount: row.riskCount ?? (risksResult.status === 'fulfilled' ? risks.length : null),
    trend,
    movers,
    summary,
    analysis,
    risks,
    risksError,
  }, true)
}

export interface HomeDashboardCards {
  strategy: DashboardCard<StrategyCardData>
  replay: DashboardCard<ReplayCardData>
  discovery: DashboardCard<ReplayCardData>
  zkfin: DashboardCard<ZkfinCardData>
}

function settled<T>(result: PromiseSettledResult<DashboardCard<T>>): DashboardCard<T> {
  return result.status === 'fulfilled' ? result.value : error<T>(result.reason)
}

export type HomeCardSettledCallback = (
  kind: keyof HomeDashboardCards,
  card: HomeDashboardCards[keyof HomeDashboardCards],
) => void

export async function loadHomeDashboard(
  day: string,
  deps = defaultDashboardDependencies,
  onSettled?: HomeCardSettledCallback,
): Promise<HomeDashboardCards> {
  const track = <K extends keyof HomeDashboardCards>(
    kind: K,
    promise: Promise<HomeDashboardCards[K]>,
  ): Promise<HomeDashboardCards[K]> => promise.then(
    (card) => {
      onSettled?.(kind, card)
      return card
    },
    (reason) => {
      const card = error(reason) as HomeDashboardCards[K]
      onSettled?.(kind, card)
      return card
    },
  )

  const results = await Promise.allSettled([
    track('strategy', loadStrategyCard(day, deps)),
    track('replay', loadReplayCard(day, deps)),
    track('discovery', loadDiscoveryCard(day, deps)),
    track('zkfin', loadZkfinCard(day, deps)),
  ])
  return {
    strategy: settled(results[0]),
    replay: settled(results[1]),
    discovery: settled(results[2]),
    zkfin: settled(results[3]),
  }
}

export async function loadHomeCard<K extends keyof HomeDashboardCards>(
  kind: K,
  day: string,
  deps = defaultDashboardDependencies,
): Promise<HomeDashboardCards[K]> {
  try {
    if (kind === 'strategy') return await loadStrategyCard(day, deps) as HomeDashboardCards[K]
    if (kind === 'replay') return await loadReplayCard(day, deps) as HomeDashboardCards[K]
    if (kind === 'discovery') return await loadDiscoveryCard(day, deps) as HomeDashboardCards[K]
    return await loadZkfinCard(day, deps) as HomeDashboardCards[K]
  } catch (reason) {
    return error(reason) as HomeDashboardCards[K]
  }
}

export async function probeHomeCatalogs(
  cacheBust: boolean,
  signal?: AbortSignal,
  selectedDay?: string,
): Promise<TextFetchResult> {
  if (!datasourceConfig.features.zkfin) {
    return dataRepository.getCatalogProbe(cacheBust, signal)
  }
  // legacy 源不做 catalog 探测；日期尚未初始化时返回 pending 基线，
  // 避免首页首次探针早于 onMounted 时因策略 catalog 缺失被误标 unavailable。
  if (datasourceConfig.data.zkfinSource === 'legacy-markdown' && !selectedDay) {
    return { text: 'pending-selected-date', status: 'ok' }
  }
  const zkfinProbe = datasourceConfig.data.zkfinSource === 'legacy-markdown'
    ? zkfinRepository.getSelectedDayProbe(selectedDay!, cacheBust, signal)
    : zkfinRepository.getCatalogProbe(cacheBust, signal)
  const [strategyCatalog, zkfinCatalog] = await Promise.all([
    dataRepository.getCatalogProbe(cacheBust, signal),
    zkfinProbe,
  ])
  if (strategyCatalog.status !== 'ok' && zkfinCatalog.status !== 'ok') {
    return {
      text: null,
      status: strategyCatalog.status === 'error' || zkfinCatalog.status === 'error'
        ? 'error'
        : 'missing',
    }
  }
  return {
    text: `${strategyCatalog.text ?? ''}\n${zkfinCatalog.text ?? ''}`,
    status: 'ok',
  }
}

export interface HomeDefaultDateInput {
  queryDate?: unknown
  todayHasData: boolean
  latestAvailable?: string
  today: string
}

/**
 * 首页默认日期：URL query 优先；无 query 时今天有数据用今天，否则最新可用日，再无则今天。
 */
export function resolveHomeDefaultDate(input: HomeDefaultDateInput): string {
  const query = typeof input.queryDate === 'string' && /^\d{8}$/.test(input.queryDate)
    ? input.queryDate
    : ''
  if (query) return query
  if (input.todayHasData && /^\d{8}$/.test(input.today)) return input.today
  if (typeof input.latestAvailable === 'string' && /^\d{8}$/.test(input.latestAvailable)) {
    return input.latestAvailable
  }
  return input.today
}

export async function getLatestHomeDay(
  deps = defaultDashboardDependencies,
): Promise<string> {
  const legacy = datasourceConfig.data.zkfinSource === 'legacy-markdown'
  const zkfinPromise: Promise<string[]> = !datasourceConfig.features.zkfin
    ? Promise.resolve([])
    : legacy
      ? (deps.getZkfinLatestDay
        ? deps.getZkfinLatestDay().then((day) => (day ? [day] : []))
        : Promise.resolve([]))
      : deps.getZkfinCatalog().then((rows) => rows.map((row) => row.day))
  const [strategyResult, zkfinResult] = await Promise.allSettled([
    deps.getStrategyCatalog(),
    zkfinPromise,
  ])
  const days = [
    ...(strategyResult.status === 'fulfilled'
      ? strategyResult.value.map((row) => row.day)
      : []),
    ...(zkfinResult.status === 'fulfilled' ? zkfinResult.value : []),
  ].filter((day) => /^\d{8}$/.test(day))
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  return days.filter((day) => day <= today).sort().at(-1) ?? ''
}
