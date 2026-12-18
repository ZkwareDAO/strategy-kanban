import type { BacktestRunRow, CatalogDay, ManifestEntryV2 } from '@/models/dataset'
import type { OrderPosition } from '@/models/performance'
import type {
  ZkfinAnalysis,
  ZkfinDailyRow,
  ZkfinRiskWarning,
  ZkfinSummary,
} from '@/models/zkfin'
import { dataRepository } from '@/data'
import { datasourceConfig } from '@/data/config'
import { zkfinRepository } from '@/data/repository/zkfinRepository'
import { loadOrderPositions } from './livePerformance'
import { groupBacktestRuns, type BacktestRunGroupRow } from './backtestRuns'
import { splitRealizedAndOpen } from '@/utils/positionSplit'
import { compactToIso } from './catalog'

export interface DashboardDependencies {
  getManifest(day: string): Promise<ManifestEntryV2[]>
  loadOrders(day: string, strategies: string[]): Promise<OrderPosition[]>
  getDayRuns(day: string, options: { source?: string; latestOnly?: boolean }): Promise<BacktestRunRow[]>
  getDiscoveryRuns(options: { source?: string; latestOnly?: boolean }): Promise<BacktestRunRow[]>
  getZkfinDaily(): Promise<ZkfinDailyRow[]>
  getZkfinSummary(day: string): Promise<ZkfinSummary | null>
  getZkfinAnalysis(day: string): Promise<ZkfinAnalysis | null>
  getZkfinRisks(day: string): Promise<ZkfinRiskWarning[]>
  getStrategyCatalog(): Promise<CatalogDay[]>
  getZkfinCatalog(): Promise<Array<{ day: string }>>
}

export const defaultDashboardDependencies: DashboardDependencies = {
  getManifest: (day) => dataRepository.getDayManifest(day),
  loadOrders: (day, strategies) => loadOrderPositions([
    { day, strategies, hasLive: true, hasBacktest: false, updatedAt: '' },
  ]),
  getDayRuns: (day, options) => dataRepository.getDayRuns(day, options),
  getDiscoveryRuns: (options) => dataRepository.getDiscoveryRuns(options),
  getZkfinDaily: () => zkfinRepository.getDailySummaries(),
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
  const emptyStrategies = new Set(
    rows.filter((row) => row.signalsProcessed === 0).map((row) => row.strategy),
  ).size
  return ready({
    strategies: new Set(rows.map((row) => row.strategy)).size,
    batches: groups.length,
    symbols: new Set(rows.map((row) => row.symbol)).size,
    ...roeSummary(groups),
    signals: rows.reduce((sum, row) => sum + row.signalsProcessed, 0),
    emptyStrategies,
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
}

export async function loadZkfinCard(
  day: string,
  deps = defaultDashboardDependencies,
): Promise<DashboardCard<ZkfinCardData>> {
  if (!datasourceConfig.features.zkfin) return ready<ZkfinCardData>(null, false)
  const all = await deps.getZkfinDaily()
  const isoDay = /^\d{8}$/.test(day) ? compactToIso(day) : day
  const index = all.findIndex((row) => row.date === isoDay)
  if (index < 0) return ready<ZkfinCardData>(null, false)
  const row = all[index]
  const [summaryResult, analysisResult, risksResult] = await Promise.allSettled([
    deps.getZkfinSummary(day),
    deps.getZkfinAnalysis(day),
    deps.getZkfinRisks(day),
  ])
  const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : null
  const analysis = analysisResult.status === 'fulfilled' ? analysisResult.value : null
  const risks = risksResult.status === 'fulfilled' ? risksResult.value : []
  const trend = all
    .filter((item) => item.date <= isoDay && item.netAssets !== null)
    .slice(-30)
    .map((item) => item.netAssets as number)

  return ready({
    ...row,
    riskCount: row.riskCount ?? risks.length,
    trend,
    movers: summary?.portfolioMovers ?? [],
    summary,
    analysis,
    risks,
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

export async function loadHomeDashboard(
  day: string,
  deps = defaultDashboardDependencies,
): Promise<HomeDashboardCards> {
  const results = await Promise.allSettled([
    loadStrategyCard(day, deps),
    loadReplayCard(day, deps),
    loadDiscoveryCard(day, deps),
    loadZkfinCard(day, deps),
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

export async function getLatestHomeDay(
  deps = defaultDashboardDependencies,
): Promise<string> {
  const [strategyResult, zkfinResult] = await Promise.allSettled([
    deps.getStrategyCatalog(),
    datasourceConfig.features.zkfin ? deps.getZkfinCatalog() : Promise.resolve([]),
  ])
  const days = [
    ...(strategyResult.status === 'fulfilled'
      ? strategyResult.value.map((row) => row.day)
      : []),
    ...(zkfinResult.status === 'fulfilled'
      ? zkfinResult.value.map((row) => row.day)
      : []),
  ].filter((day) => /^\d{8}$/.test(day))
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  return days.filter((day) => day <= today).sort().at(-1) ?? ''
}
