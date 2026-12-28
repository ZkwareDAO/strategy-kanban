import { describe, expect, it, vi } from 'vitest'
import {
  loadZkfin2027Card,
  toIsoHomeDate,
  type Zkfin2027CardRepository,
} from './zkfin2027Card'
import { parseZkfin2027Report } from '@/data/adapters/zkfin2027'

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

function fakeRepo(reportsByDate: Record<string, unknown>) {
  const getReport = vi.fn(async (date: string) => (
    reportsByDate[date]
      ? { value: reportsByDate[date], status: 'ok' as const }
      : { value: null, status: 'missing' as const }
  ))
  return {
    repository: { getReport } as unknown as Zkfin2027CardRepository,
    getReport,
  }
}

describe('zkfin2027Card 日期口径', () => {
  it('YYYYMMDD 与 YYYY-MM-DD 归一为 ISO，非法返回空串', () => {
    expect(toIsoHomeDate('20261225')).toBe('2026-12-25')
    expect(toIsoHomeDate('2026-12-25')).toBe('2026-12-25')
    expect(toIsoHomeDate('bad')).toBe('')
    expect(toIsoHomeDate('2026-02-30')).toBe('')
  })
})

describe('loadZkfin2027Card', () => {
  it('直接读取所选日期：映射指标、日变动与趋势，不回退', async () => {
    const repo = fakeRepo({
      '2026-12-23': report({ date: '2026-12-23', net: null, assets: '1022107.12', pending: true }),
      '2026-12-24': report({ date: '2026-12-24', net: '757096.87', assets: '1039658.28', liabilities: '282561.41' }),
      '2026-12-25': report({ date: '2026-12-25', net: '751192.52' }),
    })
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

  it('趋势窗口为显示日起前推 30 个连续日历日', async () => {
    const repo = fakeRepo({ '2026-12-25': report({ date: '2026-12-25' }) })
    await loadZkfin2027Card('2026-12-25', repo.repository)
    const dates = repo.getReport.mock.calls.map((call) => String(call[0])).sort()
    expect(dates).toHaveLength(30)
    expect(dates[0]).toBe('2026-11-26')
    expect(dates.at(-1)).toBe('2026-12-25')
  })

  it('选中日无数据：空态占位且不回退旧日期', async () => {
    const repo = fakeRepo({
      '2026-12-24': report({ date: '2026-12-24', net: '757096.87' }),
      '2026-12-25': report({ date: '2026-12-25', net: '751192.52' }),
    })
    const card = await loadZkfin2027Card('2026-12-21', repo.repository)
    expect(repo.getReport).toHaveBeenCalledWith('2026-12-21')
    expect(repo.getReport).not.toHaveBeenCalledWith('2026-12-25')
    expect(card).toMatchObject({ status: 'ready', hasData: true, data: { available: false, requestedDate: '2026-12-21' } })
  })

  it('缺日/404 跳过，不编造点也不报错', async () => {
    const repo = fakeRepo({
      '2026-12-24': report({ date: '2026-12-24', net: '757096.87' }),
      '2026-12-25': report({ date: '2026-12-25', net: '751192.52' }),
    })
    const card = await loadZkfin2027Card('2026-12-25', repo.repository)
    expect(card.data?.trend).toEqual([
      { date: '2026-12-24', value: 757096.87 },
      { date: '2026-12-25', value: 751192.52 },
    ])
  })

  it('pending 与未定价代币数量（0 也返回 0）透传', async () => {
    const repo = fakeRepo({ '2026-12-25': report({ pending: true, unpriced: [] }) })
    const card = await loadZkfin2027Card('2026-12-25', repo.repository)
    expect(card.data?.liabilitiesPending).toBe(true)
    expect(card.data?.unpricedCount).toBe(0)
    expect(card.data?.netAssetsChangeU).toBeNull()
  })

  it('报告读取错误：error 状态不抛错', async () => {
    const getReport = vi.fn(async () => ({ value: null, status: 'error' as const }))
    const repository = { getReport } as unknown as Zkfin2027CardRepository
    const card = await loadZkfin2027Card('2026-12-25', repository)
    expect(card.status).toBe('error')
    expect(card.error).toContain('报告读取失败')
  })
})
