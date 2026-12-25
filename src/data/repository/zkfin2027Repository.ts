import { datasourceConfig } from '@/data/config'
import { http, type HttpClient, type JsonFetchResult } from '@/data/http'
import { buildPath, joinUrl } from '@/data/path'
import { parseZkfin2027Index, parseZkfin2027Report } from '@/data/adapters/zkfin2027'
import type { Zkfin2027Index, Zkfin2027Report } from '@/models/zkfin2027'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * 新版 zkfin2027 报告读取器（只读）。
 *
 * 只请求 `<base>/index.json` 与 `<base>/<date>/report.json`，
 * 404/缺失与网络/解析错误分开返回，由页面决定空态或重试。
 */
export class Zkfin2027Repository {
  private readonly baseUrl: string
  private readonly client: HttpClient

  constructor(
    baseUrl: string = datasourceConfig.data.zkfin2027BaseUrl,
    client: HttpClient = http,
  ) {
    this.baseUrl = baseUrl
    this.client = client
  }

  private url(relativePath: string): string {
    return joinUrl(this.baseUrl, relativePath)
  }

  /** 清空共享 HTTP 缓存；页面刷新/自动检查更新前调用，避免读到会话内缓存的旧报告。 */
  clearCache(): void {
    this.client.clearCache()
  }

  async getIndex(): Promise<JsonFetchResult<Zkfin2027Index>> {
    const result = await this.client.fetchJsonWithStatus<unknown>(this.url('index.json'))
    if (result.status !== 'ok') return { value: null, status: result.status }
    return { value: parseZkfin2027Index(result.value), status: 'ok' }
  }

  async getReport(date: string): Promise<JsonFetchResult<Zkfin2027Report>> {
    if (!DATE_RE.test(date)) return { value: null, status: 'missing' }
    const relativePath = buildPath('{date}/report.json', { date })
    const result = await this.client.fetchJsonWithStatus<unknown>(this.url(relativePath))
    if (result.status !== 'ok') return { value: null, status: result.status }
    return { value: parseZkfin2027Report(result.value), status: 'ok' }
  }
}

export const zkfin2027Repository = new Zkfin2027Repository()
