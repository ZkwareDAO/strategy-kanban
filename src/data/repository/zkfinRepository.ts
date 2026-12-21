import { datasourceConfig, type DatasourceConfig } from '@/data/config'
import { http, type HttpClient } from '@/data/http'
import { buildPath, joinUrl } from '@/data/path'
import type { OverridablePathKey } from '@/data/contract'
import { parseMarkdownTable } from '@/data/adapters/markdownTable'
import { parseCsv } from '@/utils/csv'
import {
  parseAnalysis,
  parseDailySummaryRows,
  parseDebtRows,
  parsePortfolioRows,
  parseRiskWarningRows,
  parseSummary,
  parseZkfinCatalogRows,
} from '@/data/adapters/zkfin'
import {
  applyLegacyTotalAssets,
  applyPreviousAsset,
  dedupeLegacyRisks,
  parseLegacyAssetReport,
  parseLegacyDebtRows,
  parseLegacyPortfolios,
  parseLegacyRiskRows,
} from '@/data/adapters/zkfinLegacy'
import { shiftCompactDate } from '@/utils/compactDate'
import { mapWithConcurrency } from '@/utils/concurrency'
import type {
  ZkfinAnalysis,
  ZkfinCatalogDay,
  ZkfinDailyRow,
  ZkfinDayBundle,
  ZkfinDebt,
  ZkfinPortfolio,
  ZkfinRiskWarning,
  ZkfinSummary,
} from '@/models/zkfin'

const ZKFIN_KEYS = new Set<OverridablePathKey>([
  'zkfinCatalog',
  'zkfinDailySummary',
  'zkfinDaySummary',
  'zkfinDayAnalysis',
  'zkfinDayReport',
  'zkfinPortfolios',
  'zkfinDebts',
  'zkfinRiskWarnings',
])

function monthOf(day: string): string {
  return day.slice(0, 6)
}

function dottedDay(day: string): string {
  return `${day.slice(0, 4)}_${day.slice(4, 6)}_${day.slice(6, 8)}`
}

function isoFromCompact(day: string): string {
  return `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`
}

function compactFromIso(date: string): string {
  return date.replace(/-/g, '')
}

function abortError(): Error {
  if (typeof DOMException !== 'undefined') return new DOMException('Aborted', 'AbortError')
  const error = new Error('Aborted')
  error.name = 'AbortError'
  return error
}

function isAbortError(reason: unknown): boolean {
  return typeof reason === 'object' && reason !== null &&
    (reason as { name?: string }).name === 'AbortError'
}

/** 让共享 Promise 在调用方 signal abort 时立即结束，避免被其他调用方的网络等待拖住。 */
function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (reason) => {
        signal.removeEventListener('abort', onAbort)
        reject(reason)
      },
    )
  })
}

/** legacy 相邻基期缺文件时，最多再向前回探的天数。 */
const LEGACY_BASE_BACKFILL_DAYS = 7

/** legacy 无日期索引：从今天起向前最多回探的天数，覆盖一个月内产出延迟。 */
export const MAX_LEGACY_LOOKBACK_DAYS = 31

/** legacy 报告数据日期可滞后于目录日：按数据日期取资产时最多向后探测的天数。 */
export const LEGACY_DATA_LOOKAHEAD_DAYS = 7

function todayCompact(): string {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '')
}

interface LegacyAssetPending {
  controller: AbortController
  promise: Promise<ZkfinDailyRow | null>
  waiters: number
  settled: boolean
}

export class ZkfinDataRepository {
  private readonly config: DatasourceConfig
  private readonly client: HttpClient
  private readonly legacy: boolean
  private readonly legacyAssetPromises = new Map<string, LegacyAssetPending>()
  private readonly legacyAssetCache = new Map<string, ZkfinDailyRow>()
  private legacyEpoch = 0

  constructor(config: DatasourceConfig = datasourceConfig, client: HttpClient = http) {
    this.config = config
    this.client = client
    this.legacy = config.data.zkfinSource === 'legacy-markdown'
  }

  private url(key: OverridablePathKey, params: Record<string, string> = {}): string {
    if (!ZKFIN_KEYS.has(key)) throw new Error(`Not a zkfin path: ${key}`)
    const template = this.config.paths.overrides[key] ?? this.config.paths[key]
    return joinUrl(this.config.data.zkfinBaseUrl, buildPath(template, params))
  }

  private legacyUrl(relativePath: string): string {
    return joinUrl(this.config.data.zkfinBaseUrl, relativePath)
  }

  clearCache(): void {
    this.client.clearCache()
    this.legacyEpoch += 1
    this.legacyAssetCache.clear()
    this.legacyAssetPromises.clear()
  }

  private async csv(url: string): Promise<Record<string, string>[]> {
    const result = await this.client.fetchCsvWithStatus(url)
    if (result.status === 'error') throw new Error(`zkfin 数据读取失败：${url}`)
    return result.rows
  }

  private async text(url: string, signal?: AbortSignal): Promise<string | null> {
    if (signal?.aborted) throw abortError()
    const result = await raceAbort(this.client.fetchTextWithStatus(url, signal), signal)
    if (signal?.aborted) throw abortError()
    if (result.status === 'error') throw new Error(`zkfin 数据读取失败：${url}`)
    return result.text
  }

  private async json<T>(url: string): Promise<T | null> {
    const result = await this.client.fetchJsonWithStatus<T>(url)
    if (result.status === 'error') throw new Error(`zkfin 数据读取失败：${url}`)
    return result.value
  }

  private async firstText(urls: string[]): Promise<string | null> {
    for (const url of urls) {
      const text = await this.text(url)
      if (text !== null) return text
    }
    return null
  }

  private legacyDayFile(day: string, name: string): string {
    return `portfolios/${monthOf(day)}/${day}/${name}`
  }

  /**
   * legacy 最新资产数据日：从今天起向前有界探测 asset-report，取报告内数据日期。
   * 目录名只是同步日，可能晚于或早于报告数据日期，一律以报告内 Date 为准。
   */
  async getLatestAvailableDataDay(
    today = todayCompact(),
    maxLookbackDays = MAX_LEGACY_LOOKBACK_DAYS,
  ): Promise<string> {
    if (!this.legacy || !/^\d{8}$/.test(today)) return ''
    let cursor = today
    for (let step = 0; step < maxLookbackDays && cursor; step += 1) {
      let asset: ZkfinDailyRow | null = null
      try {
        asset = await this.readLegacyAssetReport(cursor)
      } catch {
        // 5xx/网络错误不当作命中，跳过该日继续有界探测
        asset = null
      }
      if (asset?.date) {
        const compact = compactFromIso(asset.date)
        if (/^\d{8}$/.test(compact) && compact <= today) return compact
      }
      cursor = shiftCompactDate(cursor, -1)
    }
    return ''
  }

  /**
   * legacy 按数据日期取当日资产：仅当某目录报告内数据日期 == 所选日才算命中。
   * 目录日可滞后（如 12-18 资产在 dir 20261219），故从 D 向后有界探测 D..D+7，
   * 遇到 404 即停；报告日期不符（如 dir 20261221 仍是 12-18）返回 null。
   */
  async getAssetForDataDate(
    day: string,
    options: { today?: string; signal?: AbortSignal } = {},
  ): Promise<ZkfinDailyRow | null> {
    if (!/^\d{8}$/.test(day)) return null
    if (!this.legacy) {
      const rows = await this.getDailySummaries()
      return rows.find((row) => row.date === isoFromCompact(day)) ?? null
    }
    const { signal } = options
    if (signal?.aborted) throw abortError()
    const today = options.today ?? todayCompact()
    const lookaheadBound = shiftCompactDate(day, LEGACY_DATA_LOOKAHEAD_DAYS)
    const tomorrow = /^\d{8}$/.test(today) ? shiftCompactDate(today, 1) : lookaheadBound
    const limit = lookaheadBound < tomorrow ? lookaheadBound : tomorrow
    let cursor = day
    for (let step = 0; step <= LEGACY_DATA_LOOKAHEAD_DAYS && cursor && cursor <= limit; step += 1) {
      if (signal?.aborted) throw abortError()
      const asset = await this.readLegacyAssetReport(cursor, signal)
      // 到 404 停：目录缺失说明数据尚未同步到更晚日期，无需继续向后扫
      if (!asset) break
      if (asset.date === isoFromCompact(day)) return asset
      cursor = shiftCompactDate(cursor, 1)
    }
    return null
  }

  private legacyDebtUrls(day: string): string[] {
    const filename = `digital_project_utc_${dottedDay(day)}.csv`
    return [
      `debts/${monthOf(day)}/${filename}`,
      `debts/${filename}`,
    ]
  }

  /** 旧 normalized 源读 catalog；legacy 已拍板不依赖日期索引，不发 catalog 请求。 */
  async getCatalog(): Promise<ZkfinCatalogDay[]> {
    if (this.legacy) return []
    return parseZkfinCatalogRows(await this.csv(this.url('zkfinCatalog')))
  }

  async getCatalogProbe(cacheBust = false, signal?: AbortSignal) {
    const url = this.url('zkfinCatalog')
    return this.client.fetchTextWithStatus(
      cacheBust ? `${url}?t=${Date.now()}` : url,
      signal,
      { bypassCache: true },
    )
  }

  async getDailySummaries(): Promise<ZkfinDailyRow[]> {
    // 顶层汇总 CSV 可能长期未更新，不能作为 legacy 当日数据或自动探针。
    if (this.legacy) return []
    const rows = await this.csv(this.url('zkfinDailySummary'))
    return parseDailySummaryRows(rows)
  }

  /**
   * 共享 in-flight 请求使用内部 AbortController，不绑定任何调用方 signal。
   * 每个调用方只取消自己的等待；当最后一个等待者取消（waiters=0）时才中止底层请求
   * 并同步移除 pending，避免旧 range 的 abort 误杀 loadDay/新日期调用方。
   */
  private waitLegacyAsset(
    day: string,
    entry: LegacyAssetPending,
    signal?: AbortSignal,
  ): Promise<ZkfinDailyRow | null> {
    if (signal?.aborted) return Promise.reject(abortError())
    entry.waiters += 1
    return new Promise<ZkfinDailyRow | null>((resolve, reject) => {
      let done = false
      const release = () => {
        if (done) return
        done = true
        if (signal) signal.removeEventListener('abort', onAbort)
        entry.waiters -= 1
        if (entry.waiters <= 0 && !entry.settled) {
          // 无任何调用方等待：取消底层请求并同步移除映射，新调用会另起请求。
          entry.settled = true
          this.legacyAssetPromises.delete(day)
          entry.controller.abort()
        }
      }
      const onAbort = () => {
        release()
        reject(abortError())
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      entry.promise.then(
        (asset) => {
          release()
          resolve(asset)
        },
        (reason) => {
          release()
          reject(reason)
        },
      )
    })
  }

  private readLegacyAssetReport(
    day: string,
    signal?: AbortSignal,
  ): Promise<ZkfinDailyRow | null> {
    if (signal?.aborted) return Promise.reject(abortError())
    const cached = this.legacyAssetCache.get(day)
    if (cached) return Promise.resolve(cached)
    let entry = this.legacyAssetPromises.get(day)
    if (!entry) {
      const controller = new AbortController()
      const epoch = this.legacyEpoch
      const promise = (async () => {
        const markdown = await this.text(
          this.legacyUrl(this.legacyDayFile(day, 'daily-asset-report.md')),
          controller.signal,
        )
        const rows = parseLegacyAssetReport(parseMarkdownTable(markdown))
        const latest = rows.sort((a, b) => b.date.localeCompare(a.date))[0]
        const asset = latest ? { ...latest, sourceDay: day } : null
        // 只缓存非空结果；404/空文本不缓存，文件同步出现后无需 clearCache 也能识别。
        if (asset && epoch === this.legacyEpoch) this.legacyAssetCache.set(day, asset)
        return asset
      })()
      const created: LegacyAssetPending = {
        controller,
        promise,
        waiters: 0,
        settled: false,
      }
      entry = created
      this.legacyAssetPromises.set(day, created)
      const cleanup = () => {
        created.settled = true
        if (this.legacyAssetPromises.get(day) === created) {
          this.legacyAssetPromises.delete(day)
        }
      }
      // 保留 in-flight 去重：请求结束后（无论成败/缺失）立即移除，不保留负缓存。
      void promise.then(cleanup, cleanup)
    }
    return this.waitLegacyAsset(day, entry, signal)
  }

  /**
   * 以所选目录 asset-report 的表内最大业务日期为有效数据日期；缺失时退回目录日。
   * asset-report 网络/5xx 不连带阻断风险与负债：降级用目录日，资产块仍显式报错。
   */
  private async resolveLegacyDataDate(day: string, signal?: AbortSignal): Promise<string> {
    try {
      const asset = await this.readLegacyAssetReport(day, signal)
      return asset?.date ?? isoFromCompact(day)
    } catch (reason) {
      if (signal?.aborted || isAbortError(reason)) throw reason
      return isoFromCompact(day)
    }
  }

  async getAssetReport(
    day: string,
    options: { withCurrency?: boolean } = {},
  ): Promise<ZkfinDailyRow | null> {
    if (!this.legacy) {
      const rows = await this.getDailySummaries()
      const iso = isoFromCompact(day)
      return rows.find((row) => row.date === iso) ?? null
    }
    const asset = await this.readLegacyAssetReport(day)
    if (!asset) return null
    // 首页 D 卡只用核心三项，不读取 total-assets，避免币种文件故障拖垮整张卡。
    if (options.withCurrency === false) return asset
    const totalMarkdown = await this.text(
      this.legacyUrl(this.legacyDayFile(day, 'daily-total-assets.md')),
    )
    const totalRows = parseMarkdownTable(totalMarkdown)
    // 日变动只使用调用方明确提供的上一快照；此处不向前扫历史。
    return applyLegacyTotalAssets(asset, totalRows)
  }

  /**
   * 按明确目录日读取区间与基期；404 跳过，网络/5xx 显式失败。
   * 锚点为所选目录 asset-report 的表内最大业务日期（目录日可能晚于表内 Date），
   * 向前取满 days 天；若目标基期日缺文件，再逐日回探最多 7 天直至遇到最近可用点。
   */
  async getAssetRange(
    endDay: string,
    days: 7 | 30 | 90,
    signal?: AbortSignal,
  ): Promise<ZkfinDailyRow[]> {
    if (!this.legacy) return this.getDailySummaries()
    if (signal?.aborted) throw abortError()
    const selected = await this.readLegacyAssetReport(endDay, signal)
    if (!selected) return []
    if (signal?.aborted) throw abortError()
    const targetBaseIso = isoFromCompact(
      shiftCompactDate(compactFromIso(selected.date), -days),
    )
    // 目录日降序遍历，同一业务日期保留较晚目录的快照，避免趋势重复点。
    const byDate = new Map<string, ZkfinDailyRow>()
    const collect = (asset: ZkfinDailyRow | null) => {
      if (asset && !byDate.has(asset.date)) byDate.set(asset.date, asset)
    }
    const hasBase = () =>
      [...byDate.keys()].some((date) => date <= targetBaseIso)
    collect(selected)
    let cursor = shiftCompactDate(endDay, -1)
    const fetchDirs = async (count: number) => {
      if (signal?.aborted) throw abortError()
      const dirs: string[] = []
      for (let index = 0; index < count && cursor; index += 1) {
        dirs.push(cursor)
        cursor = shiftCompactDate(cursor, -1)
      }
      if (dirs.length === 0) return
      const assets = await mapWithConcurrency(dirs, 6, (dir) =>
        this.readLegacyAssetReport(dir, signal))
      if (signal?.aborted) throw abortError()
      assets.forEach(collect)
    }
    await fetchDirs(days)
    for (
      let backfill = 0;
      !hasBase() && cursor && backfill < LEGACY_BASE_BACKFILL_DAYS;
      backfill += 1
    ) {
      await fetchDirs(1)
    }
    if (signal?.aborted) throw abortError()
    const points = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
    return points.map((asset, index) => applyPreviousAsset(
      asset,
      index > 0 ? points[index - 1] : null,
    ))
  }

  /**
   * legacy YTD 基期：按有效数据日期所在年份，从上一年末向前回探最近可用 asset-report。
   * 只读必要窗口（最多 31 天），不存在时返回 null 由页面显示 —，不补 0。
   */
  async getYtdBase(day: string, signal?: AbortSignal): Promise<ZkfinDailyRow | null> {
    if (!this.legacy) return null
    if (signal?.aborted) throw abortError()
    const effectiveIso = await this.resolveLegacyDataDate(day, signal)
    const year = effectiveIso.slice(0, 4)
    let cursor = shiftCompactDate(`${year}0101`, -1)
    for (let step = 0; step < 31 && cursor; step += 1) {
      if (signal?.aborted) throw abortError()
      const asset = await this.readLegacyAssetReport(cursor, signal)
      if (asset) return asset
      cursor = shiftCompactDate(cursor, -1)
    }
    return null
  }

  async getSummary(day: string): Promise<ZkfinSummary | null> {
    if (this.legacy) return null
    const raw = await this.json<unknown>(this.url('zkfinDaySummary', { day }))
    return parseSummary(raw)
  }

  async getAnalysis(day: string): Promise<ZkfinAnalysis | null> {
    if (this.legacy) return null
    const raw = await this.json<unknown>(this.url('zkfinDayAnalysis', { day }))
    return parseAnalysis(raw)
  }

  async getReport(day: string): Promise<string | null> {
    if (this.legacy) return null
    return this.client.fetchText(this.url('zkfinDayReport', { day }))
  }

  async getPortfolios(day: string): Promise<ZkfinPortfolio[]> {
    if (this.legacy) {
      const markdown = await this.text(
        this.legacyUrl(this.legacyDayFile(day, 'daily-product-positions.md')),
      )
      return parseLegacyPortfolios(parseMarkdownTable(markdown))
    }
    const rows = await this.csv(this.url('zkfinPortfolios', { day }))
    return parsePortfolioRows(rows)
  }

  async getDebts(day: string): Promise<ZkfinDebt[]> {
    if (this.legacy) {
      const effectiveIso = await this.resolveLegacyDataDate(day)
      const effectiveDay = compactFromIso(effectiveIso)
      const text = await this.firstText(
        this.legacyDebtUrls(effectiveDay).map((url) => this.legacyUrl(url)),
      )
      if (text === null) return []
      return parseLegacyDebtRows(parseCsv(text))
    }
    const rows = await this.csv(this.url('zkfinDebts', { day }))
    return parseDebtRows(rows)
  }

  async getRiskWarnings(day: string): Promise<ZkfinRiskWarning[]> {
    if (this.legacy) {
      // 风险文件按数据业务日期命名，快照复用目录日（如 20261218 复用 12-17）需对齐。
      const iso = await this.resolveLegacyDataDate(day)
      const dotted = dottedDay(compactFromIso(iso))
      const base = 'daily_report'
      const [first, second] = await Promise.all([
        this.text(this.legacyUrl(`${base}/risk_warnings_${dotted}.md`)),
        this.text(this.legacyUrl(`${base}/risk_warnings_part2_${dotted}.md`)),
      ])
      return dedupeLegacyRisks([
        ...parseLegacyRiskRows(parseMarkdownTable(first), iso, 1),
        ...parseLegacyRiskRows(parseMarkdownTable(second), iso, 2),
      ])
    }
    const rows = await this.csv(this.url('zkfinRiskWarnings', { day }))
    return parseRiskWarningRows(rows)
  }

  private legacyProbeFetch(relativePath: string, cacheBust: boolean, signal?: AbortSignal) {
    const url = this.legacyUrl(relativePath)
    return this.client.fetchTextWithStatus(
      cacheBust ? `${url}?t=${Date.now()}` : url,
      signal,
      { bypassCache: true },
    )
  }

  /** 无 catalog 时只探测所选日期的文件，不请求汇总 CSV、不扫描目录。 */
  async getSelectedDayProbe(day: string, cacheBust = false, signal?: AbortSignal) {
    const assetResult = await this.legacyProbeFetch(
      this.legacyDayFile(day, 'daily-asset-report.md'),
      cacheBust,
      signal,
    )
    if (assetResult.status === 'error') {
      // 任一 5xx/网络错误都不按缺失处理，本轮静默跳过，下一轮重试。
      return { text: null, status: 'error' as const }
    }
    let effectiveDay = day
    if (assetResult.status === 'ok' && assetResult.text) {
      const latest = parseLegacyAssetReport(parseMarkdownTable(assetResult.text))
        .sort((a, b) => b.date.localeCompare(a.date))[0]
      if (latest?.date) effectiveDay = compactFromIso(latest.date)
    }
    const names = [
      this.legacyDayFile(day, 'daily-total-assets.md'),
      this.legacyDayFile(day, 'daily-product-positions.md'),
      `daily_report/risk_warnings_${dottedDay(effectiveDay)}.md`,
      `daily_report/risk_warnings_part2_${dottedDay(effectiveDay)}.md`,
      ...this.legacyDebtUrls(effectiveDay),
    ]
    const results = await Promise.all(names.map((name) =>
      this.legacyProbeFetch(name, cacheBust, signal)))
    const all = [assetResult, ...results]
    if (all.some((result) => result.status === 'error')) {
      return { text: null, status: 'error' as const }
    }
    return {
      text: all.map((result) => `${result.status}:${result.text ?? ''}`).join('\n'),
      status: 'ok' as const,
    }
  }

  async getDayBundle(day: string): Promise<ZkfinDayBundle> {
    const [asset, summary, analysis, risks, portfolios, debts] = await Promise.allSettled([
      this.legacy ? this.getAssetReport(day) : Promise.resolve(null),
      this.getSummary(day),
      this.getAnalysis(day),
      this.getRiskWarnings(day),
      this.getPortfolios(day),
      this.getDebts(day),
    ])
    const errors: NonNullable<ZkfinDayBundle['errors']> = {}
    const failure = (key: keyof typeof errors, result: PromiseSettledResult<unknown>) => {
      if (result.status === 'rejected') {
        errors[key] = result.reason instanceof Error ? result.reason.message : '数据读取失败'
      }
    }
    failure('summary', summary)
    failure('analysis', analysis)
    failure('risks', risks)
    failure('portfolios', portfolios)
    failure('debts', debts)
    failure('asset', asset)
    return {
      asset: asset.status === 'fulfilled' ? asset.value : null,
      summary: summary.status === 'fulfilled' ? summary.value : null,
      analysis: analysis.status === 'fulfilled' ? analysis.value : null,
      risks: risks.status === 'fulfilled' ? risks.value : [],
      portfolios: portfolios.status === 'fulfilled' ? portfolios.value : [],
      debts: debts.status === 'fulfilled' ? debts.value : [],
      errors,
    }
  }
}

export const zkfinRepository = new ZkfinDataRepository(datasourceConfig, http)
