import { describe, expect, it, vi } from 'vitest'
import { normalizeConfig } from '@/data/config'
import type { HttpClient } from '@/data/http'
import {
  MAX_LEGACY_LOOKBACK_DAYS,
  ZkfinDataRepository,
} from './zkfinRepository'

function assetMd(date: string, total = '1,245,841.01', net = '825,832.23', debts = '420,008.79') {
  return `| Date | total | total_debts | net_assets |\n| --- | --- | --- | --- |\n| ${date} | ${total} | ${debts} | ${net} |\n`
}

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

function assetUrl(day: string): string {
  return `/zk/portfolios/${day.slice(0, 6)}/${day}/daily-asset-report.md`
}

function reportByDir(reports: Record<string, string>) {
  return vi.fn(async (url: string) => {
    const match = /\/portfolios\/\d{6}\/(\d{8})\/daily-asset-report\.md$/.exec(url)
    const day = match?.[1]
    if (day && reports[day]) return { text: reports[day], status: 'ok' as const }
    return { text: null, status: 'missing' as const }
  })
}

describe('zkfin legacy 数据日期口径', () => {
  it('最新资产数据日取报告内数据日期，不按目录名', async () => {
    const fetchTextWithStatus = reportByDir({
      20261221: assetMd('2026-12-18'),
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    await expect(repo.getLatestAvailableDataDay('20261221')).resolves.toBe('20261218')
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([assetUrl('20261221')])
  })

  it('今天目录缺失时向前回退，仍以报告数据日期为准', async () => {
    const fetchTextWithStatus = reportByDir({
      20261219: assetMd('2026-12-18'),
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    await expect(repo.getLatestAvailableDataDay('20261221')).resolves.toBe('20261218')
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([
      assetUrl('20261221'),
      assetUrl('20261220'),
      assetUrl('20261219'),
    ])
  })

  it('连续 404 时有界回探最多 MAX_LEGACY_LOOKBACK_DAYS 天', async () => {
    const fetchTextWithStatus = reportByDir({})
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    await expect(repo.getLatestAvailableDataDay('20261221')).resolves.toBe('')
    expect(MAX_LEGACY_LOOKBACK_DAYS).toBe(31)
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(31)
    expect(fetchTextWithStatus.mock.calls[0]?.[0]).toBe(assetUrl('20261221'))
    expect(fetchTextWithStatus.mock.calls.at(-1)?.[0]).toBe(assetUrl('20261121'))
  })

  it('5xx/网络错误不误判为命中，跳过该日继续且请求有界', async () => {
    const allError = vi.fn(async () => ({ text: null, status: 'error' as const }))
    const failing = legacyRepository(client({ fetchTextWithStatus: allError }))
    await expect(failing.getLatestAvailableDataDay('20261221')).resolves.toBe('')
    expect(allError).toHaveBeenCalledTimes(31)

    const fetchTextWithStatus = vi.fn(async (url: string) => {
      if (url === assetUrl('20261221')) return { text: null, status: 'error' as const }
      if (url === assetUrl('20261220')) return { text: assetMd('2026-12-17'), status: 'ok' as const }
      return { text: null, status: 'missing' as const }
    })
    const recovered = legacyRepository(client({ fetchTextWithStatus }))
    await expect(recovered.getLatestAvailableDataDay('20261221')).resolves.toBe('20261217')
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([
      assetUrl('20261221'),
      assetUrl('20261220'),
    ])
  })

  it('D=20261218 有界向后探测取到 dir 20261219 承载的 12-18 资产', async () => {
    const fetchTextWithStatus = reportByDir({
      20261218: assetMd('2026-12-17', '1,204,206.67', '800,032.90', '404,173.77'),
      20261219: assetMd('2026-12-18'),
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    const asset = await repo.getAssetForDataDate('20261218', { today: '20261221' })
    expect(asset).toMatchObject({
      date: '2026-12-18',
      sourceDay: '20261219',
      totalAssets: 1245841.01,
      netAssets: 825832.23,
      totalDebts: 420008.79,
    })
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([
      assetUrl('20261218'),
      assetUrl('20261219'),
    ])
  })

  it('D=20261221 报告日期为 12-18，不当作 12-21 当日数据', async () => {
    const fetchTextWithStatus = reportByDir({
      20261221: assetMd('2026-12-18'),
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    await expect(repo.getAssetForDataDate('20261221', { today: '20261221' })).resolves.toBeNull()
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([
      assetUrl('20261221'),
      assetUrl('20261222'),
    ])
  })

  it('D=20261220 无任何目录报告日期等于 D，返回 null', async () => {
    const fetchTextWithStatus = reportByDir({
      20261220: assetMd('2026-12-18'),
      20261221: assetMd('2026-12-18'),
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    await expect(repo.getAssetForDataDate('20261220', { today: '20261221' })).resolves.toBeNull()
  })

  it('D=20261214 当日目录报告日期一致，直接命中', async () => {
    const fetchTextWithStatus = reportByDir({
      20261214: assetMd('2026-12-14', '1,283,454.82', '860,156.26', '423,298.56'),
    })
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    const asset = await repo.getAssetForDataDate('20261214', { today: '20261221' })
    expect(asset).toMatchObject({
      date: '2026-12-14',
      sourceDay: '20261214',
      totalAssets: 1283454.82,
    })
    expect(fetchTextWithStatus.mock.calls.map(([url]) => url)).toEqual([assetUrl('20261214')])
  })

  it('目录与后续文件全部 404 时返回 null 不报错', async () => {
    const fetchTextWithStatus = reportByDir({})
    const repo = legacyRepository(client({ fetchTextWithStatus }))

    await expect(repo.getAssetForDataDate('20261218', { today: '20261221' })).resolves.toBeNull()
    expect(fetchTextWithStatus).toHaveBeenCalledTimes(1)
  })

  it('normalized 源不请求 legacy 文件路径', async () => {
    const fetchTextWithStatus = vi.fn(async () => ({ text: null, status: 'missing' as const }))
    const repo = new ZkfinDataRepository(
      normalizeConfig({ data: { zkfinSource: 'normalized', zkfinBaseUrl: '/zk' } }),
      client({ fetchTextWithStatus }),
    )

    await expect(repo.getLatestAvailableDataDay('20261221')).resolves.toBe('')
    expect(fetchTextWithStatus).not.toHaveBeenCalled()
  })
})
