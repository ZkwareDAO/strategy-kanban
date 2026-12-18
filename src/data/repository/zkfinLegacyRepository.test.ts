import { describe, expect, it, vi } from 'vitest'
import { normalizeConfig } from '@/data/config'
import type { HttpClient } from '@/data/http'
import { ZkfinDataRepository } from './zkfinRepository'

const ASSET_MD = '| Date | total | net_assets | total_debts |\n| --- | --- | --- | --- |\n| 2026-12-17 | 1,200 | 800 | 400 |\n'
const TOTAL_MD = '| Date | total | fil | btc | eth | usdt | fiat | doge |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| 2026-12-17 | 1,200 | 100 | 300 | 200 | 150 | 50 | 10 |\n'
const PRODUCT_MD = [
  '| Date | portfolio | holder | balance | currency | position | value_of_usdt | Price | type |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  '| 2026-12-17 | DEMO_P | h | 10 | USDT | 1 | 1,000 | 1 | spot |',
].join('\n')
const RISK_MD = '| 风险编号 | 风险内容 |\n| --- | --- |\n| 资产风险提示1 | 合成一 |\n| 重复风险 | 相同原文 |\n'
const DEBT_CSV = 'Date,name,currency,amount,portfolio,ch_name,column_name,type\n2026-12-17,DEMO_LOAN,USDT,-100,DEMO_P,合成名,合成列,loan\n'

function client(overrides: Partial<HttpClient> = {}): HttpClient {
  return {
    fetchText: vi.fn(async () => null),
    fetchTextWithStatus: vi.fn(async () => ({ text: null, status: 'missing' as const })),
    fetchJson: vi.fn(async () => null),
    fetchJsonWithStatus: vi.fn(async () => ({ value: null, status: 'missing' as const })),
    fetchCsv: vi.fn(async () => []),
    fetchCsvWithStatus: vi.fn(async () => ({ rows: [], status: 'missing' as const })),
    clearCache: vi.fn(),
    ...overrides,
  }
}

function legacyRepository(c: HttpClient) {
  return new ZkfinDataRepository(
    normalizeConfig({ data: { zkfinSource: 'legacy-markdown', zkfinBaseUrl: '/zk' } }),
    c,
  )
}

describe('ZkfinDataRepository legacy-markdown 源', () => {
  it('按日目录读取 asset-report + total-assets，不读 catalog 或 daily_summary', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('daily-asset-report.md')) return { text: ASSET_MD, status: 'ok' as const }
      if (url.endsWith('daily-total-assets.md')) return { text: TOTAL_MD, status: 'ok' as const }
      return { text: null, status: 'missing' as const }
    })
    const c = client({ fetchTextWithStatus })
    const repo = legacyRepository(c)
    const asset = await repo.getAssetReport('20261217')
    expect(asset).toMatchObject({
      date: '2026-12-17', totalAssets: 1200, netAssets: 800, totalDebts: 400,
      btcValue: 300, otherValue: 10,
    })
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([
      '/zk/portfolios/202612/20261217/daily-asset-report.md',
      '/zk/portfolios/202612/20261217/daily-total-assets.md',
    ])
    expect(await repo.getCatalog()).toEqual([])
    expect(await repo.getDailySummaries()).toEqual([])
    expect(c.fetchCsvWithStatus).not.toHaveBeenCalled()
  })

  it('getDayBundle 合并 legacy asset 与各块，不请求 summary/analysis/catalog', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('daily-asset-report.md')) return { text: ASSET_MD, status: 'ok' as const }
      if (url.endsWith('daily-total-assets.md')) return { text: TOTAL_MD, status: 'ok' as const }
      if (url.endsWith('daily-product-positions.md')) return { text: PRODUCT_MD, status: 'ok' as const }
      if (url.endsWith('risk_warnings_2026_12_17.md')) return { text: RISK_MD, status: 'ok' as const }
      if (url.endsWith('risk_warnings_part2_2026_12_17.md')) return { text: null, status: 'missing' as const }
      if (url.endsWith('digital_project_utc_2026_12_17.csv')) return { text: DEBT_CSV, status: 'ok' as const }
      return { text: null, status: 'missing' as const }
    })
    const c = client({ fetchTextWithStatus })
    const repo = legacyRepository(c)
    const bundle = await repo.getDayBundle('20261217')

    expect(bundle.asset).toMatchObject({
      date: '2026-12-17', totalAssets: 1200, netAssets: 800, totalDebts: 400, btcValue: 300,
    })
    expect(bundle.summary).toBeNull()
    expect(bundle.analysis).toBeNull()
    expect(bundle.portfolios).toHaveLength(1)
    expect(bundle.debts).toHaveLength(1)
    expect(bundle.risks).toHaveLength(2)
    expect(bundle.errors ?? {}).toEqual({})
    expect(c.fetchCsvWithStatus).not.toHaveBeenCalled()
    expect(c.fetchJsonWithStatus).not.toHaveBeenCalled()
    const urls = fetchTextWithStatus.mock.calls.map(([url]) => url)
    expect(urls.every((url) => !url.includes('catalog') && !url.includes('summary') && !url.includes('analysis'))).toBe(true)
  })

  it('legacy 单块网络错误记入 errors，不冒充缺失也不吞掉其他块', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('daily-asset-report.md')) return { text: ASSET_MD, status: 'ok' as const }
      if (url.endsWith('risk_warnings_2026_12_17.md')) return { text: null, status: 'error' as const }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const bundle = await repo.getDayBundle('20261217')
    expect(bundle.asset).toMatchObject({ totalAssets: 1200 })
    expect(bundle.errors?.risks).toContain('zkfin 数据读取失败')
    expect(bundle.risks).toEqual([])
  })

  it('负债优先读月度目录，404 回退早期根目录', async () => {
    const requested: string[] = []
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      requested.push(url)
      if (url === '/zk/debts/digital_project_utc_2026_04_30.csv') {
        return { text: DEBT_CSV, status: 'ok' as const }
      }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const debts = await repo.getDebts('20260430')
    expect(debts[0]).toMatchObject({ name: 'DEMO_LOAN', amount: -100 })
    expect(requested).toContain('/zk/debts/digital_project_utc_2026_04_30.csv')
  })

  it('组合 Markdown 无 parent 时返回空串，Price 可映射', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => (
      url.endsWith('daily-product-positions.md')
        ? { text: PRODUCT_MD, status: 'ok' as const }
        : { text: null, status: 'missing' as const }
    ))
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const [portfolio] = await repo.getPortfolios('20261217')
    expect(portfolio).toMatchObject({
      portfolio: 'DEMO_P', parentPortfolio: '', valueOfUsdt: 1000, price: 1,
    })
  })

  it('两份风险 Markdown 解析后按编号+内容去重', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('risk_warnings_2026_12_17.md')) return { text: RISK_MD, status: 'ok' as const }
      if (url.endsWith('risk_warnings_part2_2026_12_17.md')) return { text: RISK_MD, status: 'ok' as const }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const risks = await repo.getRiskWarnings('20261217')
    expect(risks).toHaveLength(2)
    expect(risks[0]).toMatchObject({ id: '资产风险提示1', category: 'asset', level: '' })
  })

  it('区间趋势只请求明确日期窗口，缺失日不补 0，基期变动为 null', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('20261217/daily-asset-report.md')) {
        return { text: ASSET_MD.replace('1,200', '1,300'), status: 'ok' as const }
      }
      if (url.endsWith('20261216/daily-asset-report.md')) {
        return { text: ASSET_MD.replace('2026-12-17', '2026-12-16'), status: 'ok' as const }
      }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const rows = await repo.getAssetRange('20261217', 7)
    expect(rows.map((row) => row.date)).toEqual(['2026-12-16', '2026-12-17'])
    expect(rows[0].netAssetsChange).toBeNull()
    expect(rows[1].netAssetsChange).toBe(0)
    expect(rows[1].sourceDay).toBe('20261217')
    const requested = fetchTextWithStatus.mock.calls.map(([url]) => url)
    expect(requested.every((url) => !url.includes('catalog'))).toBe(true)
    // 7 日窗口 7 个目录 + 所选目录；基期缺文件时再回探 7 天，共 15 个明确资产文件。
    expect(requested).toHaveLength(15)
    expect(requested).toContain('/zk/portfolios/202612/20261210/daily-asset-report.md')
    expect(requested).toContain('/zk/portfolios/202612/20261217/daily-asset-report.md')
    expect(requested).toContain('/zk/portfolios/202612/20261203/daily-asset-report.md')
  })

  it('目录日与表内数据日期不同时，同一业务日期保留较晚目录快照', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('20261217/daily-asset-report.md')) {
        return { text: ASSET_MD, status: 'ok' as const }
      }
      if (url.endsWith('20261218/daily-asset-report.md')) {
        return { text: ASSET_MD.replace('1,200', '1,250'), status: 'ok' as const }
      }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const rows = await repo.getAssetRange('20261218', 7)
    expect(rows).toHaveLength(1)
    expect(rows[0].totalAssets).toBe(1250)
    expect(rows[0].sourceDay).toBe('20261218')
    expect(rows[0].netAssetsChange).toBeNull()
  })

  it('表内日期早于目录日时以有效数据日期为锚点，7/30/90 基期可覆盖', async () => {
    const assetFor = (iso: string, total: string) =>
      ASSET_MD.replace('2026-12-17', iso).replace('1,200', total)
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      const match = /portfolios\/(\d{6})\/(\d{8})\/daily-asset-report\.md$/.exec(url)
      if (!match) return { text: null, status: 'missing' as const }
      // 目录日 = 数据日期 + 1，模拟早间同步复用前一日数据。
      const dirDay = match[2]
      const cursor = Number(dirDay.slice(6, 8))
      const monthEnd = dirDay.slice(0, 6) === '202612'
        ? cursor - 1
        : cursor - 1
      const iso = `2026-12-${String(monthEnd).padStart(2, '0')}`
      if (cursor < 11) return { text: null, status: 'missing' as const }
      return { text: assetFor(iso, '1,200'), status: 'ok' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const rows = await repo.getAssetRange('20261218', 7)
    expect(rows.map((row) => row.date)).toEqual([
      '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13',
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17',
    ])
    expect(rows.at(-1)?.sourceDay).toBe('20261218')
    expect(rows[0].sourceDay).toBe('20261211')
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(8)
  })

  it('基期日缺文件时向前回探到最近可用点，不补 0', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      const match = /portfolios\/202612\/(202612\d{2})\/daily-asset-report\.md$/.exec(url)
      if (!match) return { text: null, status: 'missing' as const }
      const dirDay = match[1]
      if (dirDay === '20261210') return { text: null, status: 'missing' as const }
      return {
        text: ASSET_MD.replace('2026-12-17', `2026-12-${dirDay.slice(6, 8)}`),
        status: 'ok' as const,
      }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const rows = await repo.getAssetRange('20261217', 7)
    expect(rows.map((row) => row.date)).toEqual([
      '2026-12-09', '2026-12-11', '2026-12-12', '2026-12-13',
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17',
    ])
    expect(rows[0].netAssetsChange).toBeNull()
    const requested = fetchTextWithStatus.mock.calls.map(([url]) => url)
    expect(requested).toContain('/zk/portfolios/202612/20261210/daily-asset-report.md')
    expect(requested).toContain('/zk/portfolios/202612/20261209/daily-asset-report.md')
    expect(requested).toHaveLength(9)
  })

  it('YTD 基期按有效数据日期年份回探上年末最近可用日，缺失跳过且不补 0', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('20251230/daily-asset-report.md')) {
        return {
          text: ASSET_MD.replace('2026-12-17', '2025-12-30'),
          status: 'ok' as const,
        }
      }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const base = await repo.getYtdBase('20261217')
    expect(base?.date).toBe('2025-12-30')
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([
      '/zk/portfolios/202612/20261217/daily-asset-report.md',
      '/zk/portfolios/202512/20251231/daily-asset-report.md',
      '/zk/portfolios/202512/20251230/daily-asset-report.md',
    ])
  })

  it('YTD 基期窗口内全缺失时返回 null 且请求数有上限', async () => {
    const fetchTextWithStatus = vi.fn(async () => ({ text: null, status: 'missing' as const }))
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    await expect(repo.getYtdBase('20261217')).resolves.toBeNull()
    // 先解析所选目录有效业务日期（1 次），再回探 31 天。
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(32)
  })

  it('快照复用目录按有效数据日期读取风险与负债，保持与资产日期一致', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.includes('/20261218/daily-asset-report.md')) return { text: ASSET_MD, status: 'ok' as const }
      if (url.includes('/20261218/daily-total-assets.md')) return { text: TOTAL_MD, status: 'ok' as const }
      if (url.includes('/20261218/daily-product-positions.md')) return { text: PRODUCT_MD, status: 'ok' as const }
      if (url.endsWith('risk_warnings_2026_12_17.md')) return { text: RISK_MD, status: 'ok' as const }
      if (url.endsWith('digital_project_utc_2026_12_17.csv')) return { text: DEBT_CSV, status: 'ok' as const }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const bundle = await repo.getDayBundle('20261218')
    expect(bundle.asset?.date).toBe('2026-12-17')
    expect(bundle.risks).toHaveLength(2)
    expect(bundle.risks[0].date).toBe('2026-12-17')
    expect(bundle.debts).toHaveLength(1)
    expect(bundle.debts[0].date).toBe('2026-12-17')
    const urls = fetchTextWithStatus.mock.calls.map(([url]) => url)
    expect(urls.some((url) => url.includes('risk_warnings_2026_12_17.md'))).toBe(true)
    expect(urls.some((url) => url.includes('digital_project_utc_2026_12_17.csv'))).toBe(true)
    expect(urls.some((url) => url.includes('2026_12_18'))).toBe(false)
  })

  it('缺失 asset-report 不做负缓存，文件出现后无需 clearCache 即可读取', async () => {
    let present = false
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('20261217/daily-asset-report.md')) {
        return present
          ? { text: ASSET_MD, status: 'ok' as const }
          : { text: null, status: 'missing' as const }
      }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    expect(await repo.getAssetReport('20261217', { withCurrency: false })).toBeNull()
    expect(await repo.getAssetRange('20261217', 7)).toEqual([])
    present = true
    const asset = await repo.getAssetReport('20261217', { withCurrency: false })
    expect(asset).toMatchObject({ date: '2026-12-17', totalAssets: 1200 })
    const rows = await repo.getAssetRange('20261217', 7)
    expect(rows).toHaveLength(1)
    expect(rows[0].totalAssets).toBe(1200)
  })

  it('同一缺失 asset-report 的并发请求仍共享 in-flight，只发一次请求', async () => {
    let release: (value: { text: null; status: 'missing' }) => void = () => {}
    const fetchTextWithStatus = vi.fn(() => new Promise<{ text: null; status: 'missing' }>((resolve) => {
      release = resolve
    }))
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const first = repo.getAssetReport('20261217', { withCurrency: false })
    const second = repo.getAssetReport('20261217', { withCurrency: false })
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(1)
    release({ text: null, status: 'missing' })
    await expect(first).resolves.toBeNull()
    await expect(second).resolves.toBeNull()
  })

  it('asset-report 5xx 时风险/负债降级按目录日读取，资产块仍显式报错', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('daily-asset-report.md')) return { text: null, status: 'error' as const }
      if (url.endsWith('risk_warnings_2026_12_17.md')) return { text: RISK_MD, status: 'ok' as const }
      if (url.endsWith('digital_project_utc_2026_12_17.csv')) return { text: DEBT_CSV, status: 'ok' as const }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const bundle = await repo.getDayBundle('20261217')
    expect(bundle.asset).toBeNull()
    expect(bundle.errors?.asset).toContain('zkfin 数据读取失败')
    expect(bundle.risks).toHaveLength(2)
    expect(bundle.debts).toHaveLength(1)
    expect(bundle.errors?.risks).toBeUndefined()
    expect(bundle.errors?.debts).toBeUndefined()
  })

  it('getAssetRange/getYtdBase 透传 AbortSignal，abort 后立即静默失败', async () => {
    const fetchTextWithStatus = vi.fn((url: string, signal?: AbortSignal) =>
      new Promise<{ text: string | null; status: 'error' }>((resolve) => {
        const finish = () => resolve({ text: null, status: 'error' })
        if (signal?.aborted) finish()
        else signal?.addEventListener('abort', finish, { once: true })
      }))
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    const rangeController = new AbortController()
    const rangePromise = repo.getAssetRange('20261217', 90, rangeController.signal)
    await Promise.resolve()
    rangeController.abort()
    await expect(rangePromise).rejects.toMatchObject({ name: 'AbortError' })
    // 底层请求绑定内部 controller，而不是首个调用方 signal；无等待者时被中止。
    expect(fetchTextWithStatus.mock.calls[0][1]).not.toBe(rangeController.signal)
    expect(fetchTextWithStatus.mock.calls[0][1]?.aborted).toBe(true)
    // selected 目录即被取消，不会继续扇出 90 个目录请求。
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(1)

    const ytdController = new AbortController()
    const ytdPromise = repo.getYtdBase('20261217', ytdController.signal)
    await Promise.resolve()
    ytdController.abort()
    await expect(ytdPromise).rejects.toMatchObject({ name: 'AbortError' })
    const ytdCall = fetchTextWithStatus.mock.calls.at(-1)
    expect(ytdCall?.[1]).not.toBe(ytdController.signal)
    expect(ytdCall?.[1]?.aborted).toBe(true)
  })

  it('共享 in-flight 不绑定首个调用方 signal：带 signal 调用 abort 后无 signal 调用仍拿到 asset', async () => {
    let resolveAsset: (value: { text: string | null; status: 'ok' }) => void = () => {}
    const fetchTextWithStatus = vi.fn((url: string, signal?: AbortSignal) => {
      if (url.endsWith('20261217/daily-asset-report.md')) {
        return new Promise<{ text: string | null; status: 'ok' }>((resolve, reject) => {
          resolveAsset = resolve
          signal?.addEventListener('abort', () => {
            const error = new Error('Aborted')
            error.name = 'AbortError'
            reject(error)
          }, { once: true })
        })
      }
      return Promise.resolve({ text: null, status: 'missing' as const })
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const controller = new AbortController()
    const rangePromise = repo.getAssetRange('20261217', 90, controller.signal)
    const assetPromise = repo.getAssetReport('20261217', { withCurrency: false })
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(1)
    const internalSignal = fetchTextWithStatus.mock.calls[0][1] as AbortSignal
    expect(internalSignal).not.toBe(controller.signal)

    controller.abort()
    await expect(rangePromise).rejects.toMatchObject({ name: 'AbortError' })
    // 仍有 loadDay 等待者：内部请求未被中止。
    expect(internalSignal.aborted).toBe(false)

    resolveAsset({ text: ASSET_MD, status: 'ok' })
    await expect(assetPromise).resolves.toMatchObject({
      date: '2026-12-17', totalAssets: 1200,
    })
  })

  it('共享 pending 仅剩取消等待者时取消底层请求并同步移除映射，新调用方另起请求', async () => {
    const pendingAssets: Array<(value: { text: string | null; status: 'ok' }) => void> = []
    const signals: AbortSignal[] = []
    const fetchTextWithStatus = vi.fn((url: string, signal?: AbortSignal) => {
      if (url.endsWith('20261217/daily-asset-report.md')) {
        if (signal) signals.push(signal)
        return new Promise<{ text: string | null; status: 'ok' }>((resolve, reject) => {
          pendingAssets.push(resolve)
          signal?.addEventListener('abort', () => {
            const error = new Error('Aborted')
            error.name = 'AbortError'
            reject(error)
          }, { once: true })
        })
      }
      return Promise.resolve({ text: null, status: 'missing' as const })
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const controller = new AbortController()
    const oldRange = repo.getAssetRange('20261217', 90, controller.signal)
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(1)
    controller.abort()
    await expect(oldRange).rejects.toMatchObject({ name: 'AbortError' })
    expect(signals[0].aborted).toBe(true)

    // 旧 pending 已同步移除：同一日期立即重新读取会创建新请求，不复用旧 AbortError。
    const freshAsset = repo.getAssetReport('20261217', { withCurrency: false })
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(2)
    expect(signals[1].aborted).toBe(false)
    pendingAssets[1]({ text: ASSET_MD, status: 'ok' })
    await expect(freshAsset).resolves.toMatchObject({ date: '2026-12-17', totalAssets: 1200 })
  })

  it('不同 signal 的并发调用共享请求，任一 abort 不影响另一方', async () => {
    let resolveAsset: (value: { text: string | null; status: 'ok' }) => void = () => {}
    const fetchTextWithStatus = vi.fn((url: string, signal?: AbortSignal) => {
      if (url.endsWith('20261217/daily-asset-report.md')) {
        return new Promise<{ text: string | null; status: 'ok' }>((resolve, reject) => {
          resolveAsset = resolve
          signal?.addEventListener('abort', () => {
            const error = new Error('Aborted')
            error.name = 'AbortError'
            reject(error)
          }, { once: true })
        })
      }
      return Promise.resolve({ text: null, status: 'missing' as const })
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const first = new AbortController()
    const second = new AbortController()
    const rangeA = repo.getAssetRange('20261217', 90, first.signal)
    const rangeB = repo.getAssetRange('20261217', 7, second.signal)
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(1)

    first.abort()
    await expect(rangeA).rejects.toMatchObject({ name: 'AbortError' })
    resolveAsset({ text: ASSET_MD, status: 'ok' })
    const rows = await rangeB
    expect(rows).toHaveLength(1)
    expect(rows[0].sourceDay).toBe('20261217')
  })

  it('D 卡核心资产读取不依赖 total-assets，币种文件故障不影响资产行', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('daily-asset-report.md')) return { text: ASSET_MD, status: 'ok' as const }
      if (url.endsWith('daily-total-assets.md')) return { text: null, status: 'error' as const }
      return { text: null, status: 'missing' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const core = await repo.getAssetReport('20261217', { withCurrency: false })
    expect(core).toMatchObject({ totalAssets: 1200, netAssets: 800, totalDebts: 400 })
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([
      '/zk/portfolios/202612/20261217/daily-asset-report.md',
    ])
    await expect(repo.getAssetReport('20261217')).rejects.toThrow('zkfin 数据读取失败')
  })

  it('所选日期探针只请求当日读取涉及的稳定文件，网络错误返回 error 而非空', async () => {
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url.endsWith('daily-asset-report.md')) return { text: ASSET_MD, status: 'ok' as const }
      return { text: null, status: 'error' as const }
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const probe = await repo.getSelectedDayProbe('20261217', false)
    expect(probe.status).toBe('error')
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([
      '/zk/portfolios/202612/20261217/daily-asset-report.md',
      '/zk/portfolios/202612/20261217/daily-total-assets.md',
      '/zk/portfolios/202612/20261217/daily-product-positions.md',
      '/zk/daily_report/risk_warnings_2026_12_17.md',
      '/zk/daily_report/risk_warnings_part2_2026_12_17.md',
      '/zk/debts/202612/digital_project_utc_2026_12_17.csv',
      '/zk/debts/digital_project_utc_2026_12_17.csv',
    ])
    const calls = fetchTextWithStatus.mock.calls as unknown as Array<[string, AbortSignal?, { bypassCache?: boolean }?]>
    expect(calls.every(([, , options]) => options?.bypassCache === true)).toBe(true)
  })

  it('所选日期不存在时探针返回非空指纹，持续轮询等待文件出现', async () => {
    const fetchTextWithStatus = vi.fn(async () => ({ text: null, status: 'missing' as const }))
    const repo = legacyRepository(client({ fetchTextWithStatus }))
    const probe = await repo.getSelectedDayProbe('20261217', false)
    expect(probe.status).toBe('ok')
    expect(probe.text).toContain('missing:')
  })
})
