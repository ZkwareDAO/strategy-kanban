import { describe, expect, it, vi } from 'vitest'
import { normalizeConfig } from '@/data/config'
import type { HttpClient } from '@/data/http'
import { ZkfinDataRepository } from './zkfinRepository'

function fakeClient(): HttpClient {
  return {
    fetchText: vi.fn(async () => ''),
    fetchTextWithStatus: vi.fn(async () => ({ text: '', status: 'ok' as const })),
    fetchJson: vi.fn(async () => ({ schema_version: 1, total_assets: 1 })),
    fetchCsv: vi.fn(async () => []),
    clearCache: vi.fn(),
  }
}

describe('ZkfinDataRepository', () => {
  it('按同源 zkfin 路径读取当日文件', async () => {
    const client = fakeClient()
    const config = normalizeConfig({ data: { zkfinBaseUrl: '/zkfin-data' } })
    const repository = new ZkfinDataRepository(config, client)

    await repository.getSummary('20261216')
    await repository.getAnalysis('20261216')
    await repository.getPortfolios('20261216')
    await repository.getDebts('20261216')
    await repository.getRiskWarnings('20261216')

    expect(vi.mocked(client.fetchJson).mock.calls.map(([url]) => url)).toEqual([
      '/zkfin-data/20261216/summary.json',
      '/zkfin-data/20261216/analysis.json',
    ])
    expect(vi.mocked(client.fetchCsv).mock.calls.map(([url]) => url)).toEqual([
      '/zkfin-data/20261216/portfolios.csv',
      '/zkfin-data/20261216/debts.csv',
      '/zkfin-data/20261216/risk_warnings.csv',
    ])
  })

  it('读取 catalog 与 daily_summary，并复用 HTTP 缓存清理', async () => {
    const client = fakeClient()
    const repository = new ZkfinDataRepository(normalizeConfig({}), client)
    await repository.getCatalog()
    await repository.getDailySummaries()
    repository.clearCache()
    expect(client.fetchCsv).toHaveBeenCalledWith('/zkfin-workspace/zkfin-data/catalog.csv')
    expect(client.fetchCsv).toHaveBeenCalledWith('/zkfin-workspace/zkfin-data/daily_summary.csv')
    expect(client.clearCache).toHaveBeenCalledOnce()
  })
})
