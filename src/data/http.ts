import { LruCache } from './cache'
import { parseCsv } from '@/utils/csv'

export interface HttpClientOptions {
  fetchImpl?: typeof fetch
  cacheEntries?: number
  maxConcurrent?: number
}

export interface TextFetchResult {
  text: string | null
  status: 'ok' | 'missing' | 'error'
}

export interface CsvFetchResult {
  rows: Record<string, string>[]
  status: 'ok' | 'missing' | 'error'
}

export interface JsonFetchResult<T> {
  value: T | null
  status: 'ok' | 'missing' | 'error'
}

export interface FetchTextOptions {
  /** 探针等一次性读取：不读也不写共享 LRU 缓存 */
  bypassCache?: boolean
}

export interface HttpClient {
  /** 读取文本；404/网络错误返回 null */
  fetchText(url: string): Promise<string | null>
  /** 保留缺失与网络失败的区别，供自动刷新决定是否停用 */
  fetchTextWithStatus(
    url: string,
    signal?: AbortSignal,
    options?: FetchTextOptions,
  ): Promise<TextFetchResult>
  /** 读取 JSON；缺失或解析失败返回 null */
  fetchJson<T>(url: string): Promise<T | null>
  /** 读取 CSV；缺失返回空数组 */
  fetchCsv(url: string): Promise<Record<string, string>[]>
  /** 新看板专用：只有 404/空文本是 missing，网络/5xx 为 error，不改变 fetchCsv 旧语义 */
  fetchCsvWithStatus(url: string): Promise<CsvFetchResult>
  /** 新看板专用 JSON 读取，缺失与解析/网络错误分开 */
  fetchJsonWithStatus<T>(url: string): Promise<JsonFetchResult<T>>
  /** 清空缓存（页面“刷新”时使用） */
  clearCache(): void
}

const DEFAULT_CACHE_ENTRIES = 256
const DEFAULT_MAX_CONCURRENT = 6

/** 固定并发信号量：超过上限的调用排队等待 */
function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0
  const waiting: Array<() => void> = []

  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= limit) {
      await new Promise<void>((resolve) => waiting.push(resolve))
    }
    active += 1
    try {
      return await task()
    } finally {
      active -= 1
      waiting.shift()?.()
    }
  }
}

/**
 * 创建数据读取客户端。
 *
 * - 同一 URL 的并发请求合并为一次；
 * - 成功结果进入 LRU 缓存，失败不缓存；
 * - 所有请求共享固定并发上限。
 */
export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const impl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  const cache = new LruCache<string, string>(
    options.cacheEntries ?? DEFAULT_CACHE_ENTRIES,
  )
  const limit = Math.max(1, options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT)
  const run = createLimiter(limit)
  const inFlight = new Map<string, Promise<TextFetchResult>>()

  async function fetchTextWithStatus(
    url: string,
    signal?: AbortSignal,
    options: FetchTextOptions = {},
  ): Promise<TextFetchResult> {
    const bypassCache = options.bypassCache === true
    if (!bypassCache) {
      const cached = cache.get(url)
      if (cached !== undefined) return { text: cached, status: 'ok' }

      // 带 signal 的请求（探针）独立发起，不加入共享 inFlight；
      // 否则任一方 abort 会连带取消另一方，或探针 signal 被业务请求复用。
      if (!signal) {
        const pending = inFlight.get(url)
        if (pending) return pending
      }
    }

    const request = (async (): Promise<TextFetchResult> => {
      try {
        return await run(async () => {
          const response = await impl(url, { signal })
          if (response.status === 404) return { text: null, status: 'missing' }
          if (!response.ok) return { text: null, status: 'error' }
          const text = await response.text()
          if (!bypassCache) cache.set(url, text)
          return { text, status: 'ok' }
        })
      } catch {
        return { text: null, status: 'error' }
      } finally {
        if (!signal && !bypassCache) inFlight.delete(url)
      }
    })()

    if (!signal && !bypassCache) {
      inFlight.set(url, request)
    }
    return request
  }

  async function fetchText(url: string): Promise<string | null> {
    return (await fetchTextWithStatus(url)).text
  }

  async function fetchJson<T>(url: string): Promise<T | null> {
    const text = await fetchText(url)
    if (text === null) return null
    try {
      return JSON.parse(text) as T
    } catch {
      return null
    }
  }

  async function fetchCsv(url: string): Promise<Record<string, string>[]> {
    const text = await fetchText(url)
    if (text === null) return []
    return parseCsv(text)
  }

  async function fetchCsvWithStatus(url: string): Promise<CsvFetchResult> {
    const result = await fetchTextWithStatus(url)
    if (result.status === 'error') return { rows: [], status: 'error' }
    if (result.status === 'missing' || result.text === null || result.text.trim() === '') {
      return { rows: [], status: 'missing' }
    }
    try {
      return { rows: parseCsv(result.text), status: 'ok' }
    } catch {
      return { rows: [], status: 'error' }
    }
  }

  async function fetchJsonWithStatus<T>(url: string): Promise<JsonFetchResult<T>> {
    const result = await fetchTextWithStatus(url)
    if (result.status === 'error') return { value: null, status: 'error' }
    if (result.status === 'missing' || result.text === null || result.text.trim() === '') {
      return { value: null, status: 'missing' }
    }
    try {
      return { value: JSON.parse(result.text) as T, status: 'ok' }
    } catch {
      return { value: null, status: 'error' }
    }
  }

  return {
    fetchText,
    fetchTextWithStatus,
    fetchJson,
    fetchCsv,
    fetchCsvWithStatus,
    fetchJsonWithStatus,
    clearCache: () => cache.clear(),
  }
}

/** 全局共享客户端 */
export const http = createHttpClient()
