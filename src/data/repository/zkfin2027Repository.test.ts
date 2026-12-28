import { describe, expect, it, vi } from 'vitest'
import type { HttpClient } from '@/data/http'
import { Zkfin2027Repository } from './zkfin2027Repository'

function fakeClient(value: unknown, status: 'ok' | 'missing' | 'error' = 'ok') {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null)
  const fetchTextWithStatus = vi.fn(async () =>
    status === 'ok' ? { text, status: 'ok' as const } : { text: null, status },
  )
  const clearCache = vi.fn()
  const client = { fetchTextWithStatus, clearCache } as unknown as HttpClient
  return { client, fetchTextWithStatus, clearCache }
}

describe('Zkfin2027Repository', () => {
  it('按 base 拼接 <date>/report.json，且不请求 index.json', async () => {
    const { client, fetchTextWithStatus } = fakeClient({})
    const repository = new Zkfin2027Repository('/zkfin2027-data/', client)

    await repository.getReport('2026-12-25')
    expect(fetchTextWithStatus).toHaveBeenCalledWith('/zkfin2027-data/2026-12-25/report.json')
    const urls = fetchTextWithStatus.mock.calls.map((call) => String(call[0]))
    expect(urls.some((url) => url.includes('index.json'))).toBe(false)
  })

  it('返回解析后的报告', async () => {
    const reportClient = fakeClient({
      totals: { total_assets_u: '1000.00', tokens: [{ token: 'ada', value_u: '0.00' }] },
    })
    const reportRepository = new Zkfin2027Repository('/zkfin2027-data', reportClient.client)
    const report = await reportRepository.getReport('2026-12-25')
    expect(report.status).toBe('ok')
    expect(report.value?.totals.totalAssetsU).toBe('1000.00')
    expect(report.value?.totals.tokens).toHaveLength(1)
  })

  it('缺失/错误状态原样透传，不伪造数据', async () => {
    const missing = fakeClient(null, 'missing')
    const missingRepository = new Zkfin2027Repository('/zkfin2027-data', missing.client)
    expect(await missingRepository.getReport('2026-12-25')).toEqual({ value: null, status: 'missing' })

    const failed = fakeClient(null, 'error')
    const failedRepository = new Zkfin2027Repository('/zkfin2027-data', failed.client)
    expect(await failedRepository.getReport('2026-12-25')).toEqual({ value: null, status: 'error' })
  })

  it('nginx SPA 兜底 HTML 按 missing 处理，不显示读取失败', async () => {
    const html = fakeClient('<!doctype html>\n<html><head></head><body></body></html>')
    const repository = new Zkfin2027Repository('/zkfin2027-data', html.client)
    expect(await repository.getReport('2026-12-26')).toEqual({ value: null, status: 'missing' })
  })

  it('非法日期不发起请求，直接按缺失处理', async () => {
    const { client, fetchTextWithStatus } = fakeClient({})
    const repository = new Zkfin2027Repository('/zkfin2027-data', client)
    expect(await repository.getReport('../../etc/passwd')).toEqual({ value: null, status: 'missing' })
    expect(fetchTextWithStatus).not.toHaveBeenCalled()
  })

  it('clearCache 清空底层 HTTP 缓存', () => {
    const { client, clearCache } = fakeClient({})
    const repository = new Zkfin2027Repository('/zkfin2027-data', client)
    repository.clearCache()
    expect(clearCache).toHaveBeenCalledTimes(1)
  })

  it('probeAvailableDates 批量探测只保留可读有数据日并升序返回', async () => {
    const reportText = JSON.stringify({
      totals: { total_assets_u: '1000.00', tokens: [{ token: 'ada', value_u: '0.00' }] },
    })
    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url === '/zkfin2027-data/2026-12-26/report.json' || url === '/zkfin2027-data/2026-12-24/report.json') {
        return { text: reportText, status: 'ok' as const }
      }
      if (url === '/zkfin2027-data/2026-12-25/report.json') {
        return { text: null, status: 'error' as const }
      }
      return { text: null, status: 'missing' as const }
    })
    const client = { fetchTextWithStatus, clearCache: vi.fn() } as unknown as HttpClient
    const repository = new Zkfin2027Repository('/zkfin2027-data', client)

    const available = await repository.probeAvailableDates([
      '2026-12-26', '2026-12-24', '2026-12-25', '../../etc/passwd',
    ])
    // 缺失/错误/非法候选都剔除，结果升序；不请求非法日期
    expect(available).toEqual(['2026-12-24', '2026-12-26'])
    const urls = fetchTextWithStatus.mock.calls.map((call) => String(call[0]))
    expect(urls.some((url) => url.includes('passwd'))).toBe(false)
    expect(urls.some((url) => url.includes('index.json'))).toBe(false)
  })
})
