import { datasourceConfig } from '@/data/config'
import { http, type HttpClient, type JsonFetchResult } from '@/data/http'
import { buildPath, joinUrl } from '@/data/path'
import { parseZkfin2027Report } from '@/data/adapters/zkfin2027'
import type { Zkfin2027Report } from '@/models/zkfin2027'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * 新版 zkfin2027 报告读取器（只读）。
 *
 * 只请求 `<base>/<date>/report.json`（W60 起不再依赖 index.json 日期清单），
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

  async getReport(date: string): Promise<JsonFetchResult<Zkfin2027Report>> {
    if (!DATE_RE.test(date)) return { value: null, status: 'missing' }
    const relativePath = buildPath('{date}/report.json', { date })
    const result = await this.client.fetchTextWithStatus(this.url(relativePath))
    if (result.status !== 'ok') return { value: null, status: result.status }
    const text = result.text?.trim() ?? ''
    // 现网 nginx 把缺失路径兜底成 SPA index.html（200 text/html）；
    // 对读页而言等同文件不存在，按 missing 走无数据页而非读取失败。
    if (text === '' || text.startsWith('<!doctype') || text.startsWith('<html')) {
      return { value: null, status: 'missing' }
    }
    try {
      return { value: parseZkfin2027Report(JSON.parse(text)), status: 'ok' }
    } catch {
      return { value: null, status: 'error' }
    }
  }

  /**
   * 批量探测候选日中哪些有可读的 report.json（W65：日期感应纯文件夹驱动）。
   *
   * 复刻 v2 DailyDashboard 的 Promise.allSettled 批量探测模式：
   * 成功者即有数据日期；缺失/网络/解析失败一律剔除，不抛出。
   * 返回值升序，调用方取末位即最新有数据日。
   */
  async probeAvailableDates(candidates: string[]): Promise<string[]> {
    const dates = candidates.filter((date) => DATE_RE.test(date))
    const results = await Promise.allSettled(dates.map((date) => this.getReport(date)))
    return dates
      .filter((_, index) => {
        const result = results[index]
        return result.status === 'fulfilled' && result.value.status === 'ok' && result.value.value !== null
      })
      .sort()
  }
}

export const zkfin2027Repository = new Zkfin2027Repository()
