import { describe, expect, it, vi } from 'vitest'
import { normalizeConfig } from '@/data/config'
import type { HttpClient } from '@/data/http'
import { ZkfinDataRepository } from './zkfinRepository'

function fakeClient(): HttpClient {
  return {
    fetchText: vi.fn(async () => ''),
    fetchTextWithStatus: vi.fn(async () => ({ text: '', status: 'ok' as const })),
    fetchCsvWithStatus: vi.fn(async () => ({ rows: [], status: 'missing' as const })),
    fetchJsonWithStatus: vi.fn(async () => ({ value: null, status: 'missing' as const })),
    fetchJson: vi.fn(async () => ({ schema_version: 1, total_assets: 1 })),
    fetchCsv: vi.fn(async () => []),
    clearCache: vi.fn(),
  }
}

describe('ZkfinDataRepository', () => {
  it('按同源 zkfin 路径读取当日文件', async () => {
    const client = fakeClient()
    const config = normalizeConfig({
      data: { zkfinBaseUrl: '/zkfin-data', zkfinSource: 'normalized' },
    })
    const repository = new ZkfinDataRepository(config, client)

    await repository.getSummary('20261216')
    await repository.getAnalysis('20261216')
    await repository.getPortfolios('20261216')
    await repository.getDebts('20261216')
    await repository.getRiskWarnings('20261216')

    expect(vi.mocked(client.fetchJsonWithStatus).mock.calls.map(([url]) => url)).toEqual([
      '/zkfin-data/20261216/summary.json',
      '/zkfin-data/20261216/analysis.json',
    ])
    expect(vi.mocked(client.fetchCsvWithStatus).mock.calls.map(([url]) => url)).toEqual([
      '/zkfin-data/20261216/portfolios.csv',
      '/zkfin-data/20261216/debts.csv',
      '/zkfin-data/20261216/risk_warnings.csv',
    ])
  })

  it('probeCacheBust=false 不追加时间戳，true 才追加', async () => {
    const client = fakeClient()
    const repository = new ZkfinDataRepository(normalizeConfig({ data: { zkfinSource: 'normalized' } }), client)
    await repository.getCatalogProbe(false)
    expect(client.fetchTextWithStatus).toHaveBeenLastCalledWith(
      '/zkfin-workspace/zkfin-data/catalog.csv', undefined, { bypassCache: true },
    )
    await repository.getCatalogProbe(true)
    expect(vi.mocked(client.fetchTextWithStatus).mock.calls.at(-1)?.[0])
      .toMatch(/catalog\.csv\?t=\d+$/)
  })

  it('严格读取在 5xx/网络错误时抛出，而不是返回空数据', async () => {
    const client = fakeClient()
    vi.mocked(client.fetchCsvWithStatus).mockResolvedValueOnce({ rows: [], status: 'error' })
    const repository = new ZkfinDataRepository(normalizeConfig({ data: { zkfinSource: 'normalized' } }), client)
    await expect(repository.getDailySummaries()).rejects.toThrow('zkfin 数据读取失败')
  })

  it('读取 catalog 与 daily_summary，并复用 HTTP 缓存清理', async () => {
    const client = fakeClient()
    const repository = new ZkfinDataRepository(normalizeConfig({ data: { zkfinSource: 'normalized' } }), client)
    await repository.getCatalog()
    await repository.getDailySummaries()
    repository.clearCache()
    expect(client.fetchCsvWithStatus).toHaveBeenCalledWith('/zkfin-workspace/zkfin-data/catalog.csv')
    expect(client.fetchCsvWithStatus).toHaveBeenCalledWith('/zkfin-workspace/zkfin-data/daily_summary.csv')
    expect(client.clearCache).toHaveBeenCalledOnce()
  })
})
