import { datasourceConfig, type DatasourceConfig } from '@/data/config'
import { http, type HttpClient } from '@/data/http'
import { buildPath, joinUrl } from '@/data/path'
import type { OverridablePathKey } from '@/data/contract'
import {
  parseAnalysis,
  parseDailySummaryRows,
  parseDebtRows,
  parsePortfolioRows,
  parseRiskWarningRows,
  parseSummary,
  parseZkfinCatalogRows,
} from '@/data/adapters/zkfin'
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

export class ZkfinDataRepository {
  private readonly config: DatasourceConfig
  private readonly client: HttpClient

  constructor(config: DatasourceConfig = datasourceConfig, client: HttpClient = http) {
    this.config = config
    this.client = client
  }

  private url(key: OverridablePathKey, params: Record<string, string> = {}): string {
    if (!ZKFIN_KEYS.has(key)) throw new Error(`Not a zkfin path: ${key}`)
    const template = this.config.paths.overrides[key] ?? this.config.paths[key]
    return joinUrl(this.config.data.zkfinBaseUrl, buildPath(template, params))
  }

  clearCache(): void {
    this.client.clearCache()
  }

  private async csv(url: string): Promise<Record<string, string>[]> {
    const result = await this.client.fetchCsvWithStatus(url)
    if (result.status === 'error') throw new Error(`zkfin 数据读取失败：${url}`)
    return result.rows
  }

  private async json<T>(url: string): Promise<T | null> {
    const result = await this.client.fetchJsonWithStatus<T>(url)
    if (result.status === 'error') throw new Error(`zkfin 数据读取失败：${url}`)
    return result.value
  }

  async getCatalog(): Promise<ZkfinCatalogDay[]> {
    return parseZkfinCatalogRows(await this.csv(this.url('zkfinCatalog')))
  }

  /** 自动刷新探针；cacheBust 由调度器开启，避免命中 HTTP/LRU 缓存 */
  async getCatalogProbe(cacheBust = false, signal?: AbortSignal) {
    const url = this.url('zkfinCatalog')
    return this.client.fetchTextWithStatus(cacheBust ? `${url}?t=${Date.now()}` : url, signal)
  }

  async getDailySummaries(): Promise<ZkfinDailyRow[]> {
    const rows = await this.csv(this.url('zkfinDailySummary'))
    return parseDailySummaryRows(rows)
  }

  async getSummary(day: string): Promise<ZkfinSummary | null> {
    const raw = await this.json<unknown>(this.url('zkfinDaySummary', { day }))
    return parseSummary(raw)
  }

  async getAnalysis(day: string): Promise<ZkfinAnalysis | null> {
    const raw = await this.json<unknown>(this.url('zkfinDayAnalysis', { day }))
    return parseAnalysis(raw)
  }

  async getReport(day: string): Promise<string | null> {
    return this.client.fetchText(this.url('zkfinDayReport', { day }))
  }

  async getPortfolios(day: string): Promise<ZkfinPortfolio[]> {
    const rows = await this.csv(this.url('zkfinPortfolios', { day }))
    return parsePortfolioRows(rows)
  }

  async getDebts(day: string): Promise<ZkfinDebt[]> {
    const rows = await this.csv(this.url('zkfinDebts', { day }))
    return parseDebtRows(rows)
  }

  async getRiskWarnings(day: string): Promise<ZkfinRiskWarning[]> {
    const rows = await this.csv(this.url('zkfinRiskWarnings', { day }))
    return parseRiskWarningRows(rows)
  }

  async getDayBundle(day: string): Promise<ZkfinDayBundle> {
    const [summary, analysis, risks, portfolios, debts] = await Promise.allSettled([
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
    return {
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
