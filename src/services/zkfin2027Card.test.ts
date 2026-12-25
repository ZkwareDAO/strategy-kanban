import { describe, expect, it, vi } from 'vitest'
import {
  loadZkfin2027Card,
  resolveZkfin2027Date,
  selectZkfin2027TrendDates,
  toIsoHomeDate,
  type Zkfin2027CardRepository,
} from './zkfin2027Card'
import { parseZkfin2027Index, parseZkfin2027Report } from '@/data/adapters/zkfin2027'

function index(dates: string[], latest = '') {
  return parseZkfin2027Index({ dates, latest })
}

interface ReportOptions {
  date?: string
  timepoint?: string
  assets?: string
  liabilities?: string
  net?: string | null
  pending?: boolean
  unpriced?: Array<{ token: string; quantity: string }>
}

function report(options: ReportOptions = {}) {
  return parseZkfin2027Report({
    header: {
      date: options.date ?? '2026-12-25',
      data_timepoint: options.timepoint ?? '0941',
    },
    totals: {
      total_assets_u: options.assets ?? '1032462.93',
      total_liabilities_u: options.liabilities ?? '281270.41',
      net_assets_u: options.net === undefined ? '751192.52' : options.net,
      liabilities_pending: options.pending ?? false,
      unpriced: options.unpriced ?? [{ token: 'unknown-token', quantity: '1' }],
    },
  })
}

function fakeRepo(indexResult: unknown, reportsByDate: Record<string, unknown>) {
  const getIndex = vi.fn(async () => indexResult)
  const getReport = vi.fn(async (date: string) => (
    reportsByDate[date]
      ? { value: reportsByDate[date], status: 'ok' as const }
      : { value: null, status: 'missing' as const }
  ))
  return {
    repository: { getIndex, getReport } as unknown as Zkfin2027CardRepository,
    getIndex,
    getReport,
  }
}

describe('zkfin2027Card 日期口径', () => {
  it('YYYYMMDD 与 YYYY-MM-DD 归一为 ISO，非法返回空串', () => {
    expect(toIsoHomeDate('20261225')).toBe('2026-12-25')
    expect(toIsoHomeDate('2026-12-25')).toBe('2026-12-25')
    expect(toIsoHomeDate('bad')).toBe('')
  })

  it('所选日期在 index 中时用所选日，否则回退 latest', () => {
    const data = index(['2026-12-23', '2026-12-24', '2026-12-25'], '2026-12-25')
    expect(resolveZkfin2027Date('2026-12-24', data)).toEqual({ date: '2026-12-24', fallback: false })
    expect(resolveZkfin2027Date('2026-12-21', data)).toEqual({ date: '2026-12-25', fallback: true })
    expect(resolveZkfin2027Date('2026-12-21', index([]))).toBeNull()
  })

  it('趋势日期取截至显示日的最近 30 个可用日期', () => {
    expect(selectZkfin2027TrendDates(['2026-12-25', '2026-12-24', '2026-12-26'], '2026-12-25'))
      .toEqual(['2026-12-24', '2026-12-25'])
    const days = Array.from({ length: 35 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`)
    expect(selectZkfin2027TrendDates(days, '2026-12-20')).toHaveLength(30)
  })
})

describe('loadZkfin2027Card', () => {
  it('选中日在 index 中：读取该日与前一可用日，映射指标、日变动与趋势', async () => {
    const repo = fakeRepo(
      { value: index(['2026-12-23', '2026-12-24', '2026-12-25'], '2026-12-25'), status: 'ok' },
      {
        '2026-12-23': report({ date: '2026-12-23', net: null, assets: '1022107.12', pending: true }),
        '2026-12-24': report({ date: '2026-12-24', net: '757096.87', assets: '1039658.28', liabilities: '282561.41' }),
        '2026-12-25': report({ date: '2026-12-25', net: '751192.52' }),
      },
    )
    const card = await loadZkfin2027Card('20261225', repo.repository)

    expect(repo.getReport).toHaveBeenCalledWith('2026-12-25')
    expect(repo.getReport).toHaveBeenCalledWith('2026-12-24')
    expect(repo.getReport).toHaveBeenCalledWith('2026-12-23')
    expect(card.status).toBe('ready')
    expect(card.hasData).toBe(true)
    expect(card.data).toMatchObject({
      available: true,
      displayDate: '2026-12-25',
      requestedDate: '2026-12-25',
      fallback: false,
      dataTimepoint: '0941',
      totalAssetsU: '1032462.93',
      totalLiabilitiesU: '281270.41',
      netAssetsU: '751192.52',
      liabilitiesPending: false,
      unpricedCount: 1,
    })
    expect(card.data?.netAssetsChangeU).toBeCloseTo(-5904.35, 2)
    expect(card.data?.netAssetsChangePct).toBeCloseTo(-5904.35 / 757096.87, 8)
    expect(card.data?.trend).toEqual([
      { date: '2026-12-23', value: null },
      { date: '2026-12-24', value: 757096.87 },
      { date: '2026-12-25', value: 751192.52 },
    ])
  })

  it('选中日命中时图截至该日、日变动用其前一可用日', async () => {
    const repo = fakeRepo(
      { value: index(['2026-12-23', '2026-12-24', '2026-12-25'], '2026-12-25'), status: 'ok' },
      {
        '2026-12-23': report({ date: '2026-12-23', net: null }),
        '2026-12-24': report({ date: '2026-12-24', net: '757096.87' }),
        '2026-12-25': report({ date: '2026-12-25', net: '751192.52' }),
      },
    )
    const card = await loadZkfin2027Card('20261224', repo.repository)
    expect(repo.getReport).not.toHaveBeenCalledWith('2026-12-25')
    expect(card.data).toMatchObject({
      displayDate: '2026-12-24',
      requestedDate: '2026-12-24',
      fallback: false,
      netAssetsChangeU: null,
      netAssetsChangePct: null,
    })
    expect(card.data?.trend).toEqual([
      { date: '2026-12-23', value: null },
      { date: '2026-12-24', value: 757096.87 },
    ])
  })

  it('选中日不在 index 中：回退 latest 并标记 fallback，同时保留 requestedDate', async () => {
    const repo = fakeRepo(
      { value: index(['2026-12-24', '2026-12-25'], '2026-12-25'), status: 'ok' },
      {
        '2026-12-24': report({ date: '2026-12-24', net: '757096.87' }),
        '2026-12-25': report({ date: '2026-12-25', net: '751192.52' }),
      },
    )
    const card = await loadZkfin2027Card('20261221', repo.repository)

    expect(repo.getReport).toHaveBeenCalledWith('2026-12-25')
    expect(card.data).toMatchObject({
      available: true,
      displayDate: '2026-12-25',
      requestedDate: '2026-12-21',
      fallback: true,
    })
  })

  it('缺日/404 跳过，不编造点也不报错', async () => {
    const repo = fakeRepo(
      { value: index(['2026-12-22', '2026-12-24', '2026-12-25'], '2026-12-25'), status: 'ok' },
      {
        '2026-12-24': report({ date: '2026-12-24', net: '757096.87' }),
        '2026-12-25': report({ date: '2026-12-25', net: '751192.52' }),
      },
    )
    const card = await loadZkfin2027Card('20261225', repo.repository)
    expect(card.data?.trend).toEqual([
      { date: '2026-12-24', value: 757096.87 },
      { date: '2026-12-25', value: 751192.52 },
    ])
  })

  it('pending 与未定价代币数量（0 也返回 0）透传', async () => {
    const repo = fakeRepo(
      { value: index(['2026-12-25'], '2026-12-25'), status: 'ok' },
      { '2026-12-25': report({ pending: true, unpriced: [] }) },
    )
    const card = await loadZkfin2027Card('20261225', repo.repository)
    expect(card.data?.liabilitiesPending).toBe(true)
    expect(card.data?.unpricedCount).toBe(0)
    expect(card.data?.netAssetsChangeU).toBeNull()
  })

  it('index 缺失 404：空态占位且不请求报告', async () => {
    const repo = fakeRepo({ value: null, status: 'missing' }, {})
    const card = await loadZkfin2027Card('20261225', repo.repository)
    expect(repo.getReport).not.toHaveBeenCalled()
    expect(card).toMatchObject({ status: 'ready', hasData: true, data: { available: false } })
  })

  it('report 缺失 404：空态占位', async () => {
    const repo = fakeRepo(
      { value: index(['2026-12-25'], '2026-12-25'), status: 'ok' },
      {},
    )
    const card = await loadZkfin2027Card('20261225', repo.repository)
    expect(card).toMatchObject({ status: 'ready', hasData: true, data: { available: false } })
  })

  it('index/report 读取错误：error 状态不抛错', async () => {
    const indexFailed = fakeRepo({ value: null, status: 'error' }, {})
    expect((await loadZkfin2027Card('20261225', indexFailed.repository)).status).toBe('error')

    const getIndex = vi.fn(async () => ({
      value: index(['2026-12-25'], '2026-12-25'),
      status: 'ok' as const,
    }))
    const getReport = vi.fn(async () => ({ value: null, status: 'error' as const }))
    const reportFailed = { getIndex, getReport } as unknown as Zkfin2027CardRepository
    const card = await loadZkfin2027Card('20261225', reportFailed)
    expect(card.status).toBe('error')
    expect(card.error).toContain('报告读取失败')
  })
})
