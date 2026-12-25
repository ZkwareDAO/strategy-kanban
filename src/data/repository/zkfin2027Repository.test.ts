import { describe, expect, it, vi } from 'vitest'
import type { HttpClient } from '@/data/http'
import { Zkfin2027Repository } from './zkfin2027Repository'

function fakeClient(value: unknown, status: 'ok' | 'missing' | 'error' = 'ok') {
  const fetchJsonWithStatus = vi.fn(async () => ({ value, status }))
  const clearCache = vi.fn()
  const client = { fetchJsonWithStatus, clearCache } as unknown as HttpClient
  return { client, fetchJsonWithStatus, clearCache }
}

describe('Zkfin2027Repository', () => {
  it('按 base 拼接 index.json 与 <date>/report.json', async () => {
    const { client, fetchJsonWithStatus } = fakeClient({ dates: ['2026-12-25'], latest: '2026-12-25' })
    const repository = new Zkfin2027Repository('/zkfin2027-data/', client)

    await repository.getIndex()
    expect(fetchJsonWithStatus).toHaveBeenLastCalledWith('/zkfin2027-data/index.json')

    await repository.getReport('2026-12-25')
    expect(fetchJsonWithStatus).toHaveBeenLastCalledWith('/zkfin2027-data/2026-12-25/report.json')
  })

  it('返回解析后的报告与索引', async () => {
    const reportClient = fakeClient({
      totals: { total_assets_u: '1000.00', tokens: [{ token: 'ada', value_u: '0.00' }] },
    })
    const reportRepository = new Zkfin2027Repository('/zkfin2027-data', reportClient.client)
    const report = await reportRepository.getReport('2026-12-25')
    expect(report.status).toBe('ok')
    expect(report.value?.totals.totalAssetsU).toBe('1000.00')
    expect(report.value?.totals.tokens).toHaveLength(1)

    const indexClient = fakeClient({ dates: ['2026-12-25', '2026-12-24'], latest: '2026-12-25' })
    const indexRepository = new Zkfin2027Repository('/zkfin2027-data', indexClient.client)
    const index = await indexRepository.getIndex()
    expect(index.status).toBe('ok')
    expect(index.value).toEqual({ dates: ['2026-12-25', '2026-12-24'], latest: '2026-12-25' })
  })

  it('缺失/错误状态原样透传，不伪造数据', async () => {
    const missing = fakeClient(null, 'missing')
    const missingRepository = new Zkfin2027Repository('/zkfin2027-data', missing.client)
    expect(await missingRepository.getIndex()).toEqual({ value: null, status: 'missing' })
    expect(await missingRepository.getReport('2026-12-25')).toEqual({ value: null, status: 'missing' })

    const failed = fakeClient(null, 'error')
    const failedRepository = new Zkfin2027Repository('/zkfin2027-data', failed.client)
    expect(await failedRepository.getIndex()).toEqual({ value: null, status: 'error' })
  })

  it('非法日期不发起请求，直接按缺失处理', async () => {
    const { client, fetchJsonWithStatus } = fakeClient({})
    const repository = new Zkfin2027Repository('/zkfin2027-data', client)
    expect(await repository.getReport('../../etc/passwd')).toEqual({ value: null, status: 'missing' })
    expect(fetchJsonWithStatus).not.toHaveBeenCalled()
  })

  it('clearCache 清空底层 HTTP 缓存', () => {
    const { client, clearCache } = fakeClient({})
    const repository = new Zkfin2027Repository('/zkfin2027-data', client)
    repository.clearCache()
    expect(clearCache).toHaveBeenCalledTimes(1)
  })
})
