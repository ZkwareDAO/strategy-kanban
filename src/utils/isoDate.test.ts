import { describe, expect, it } from 'vitest'
import {
  isValidIsoDate,
  parseZkfinDateParam,
  recentIsoDates,
  shiftIsoDate,
  todayBeijingIso,
} from './isoDate'

describe('isoDate 参数解析', () => {
  it('两种 URL 格式归一为 YYYY-MM-DD 且结果一致', () => {
    expect(parseZkfinDateParam('2026-12-28')).toBe('2026-12-28')
    expect(parseZkfinDateParam('20261228')).toBe('2026-12-28')
  })

  it('非法/伪造日期返回空串', () => {
    expect(parseZkfinDateParam('2026-02-30')).toBe('')
    expect(parseZkfinDateParam('20260230')).toBe('')
    expect(parseZkfinDateParam('2026-13-01')).toBe('')
    expect(parseZkfinDateParam('abc')).toBe('')
    expect(parseZkfinDateParam(undefined)).toBe('')
    expect(parseZkfinDateParam(['2026-12-28'])).toBe('')
  })

  it('isValidIsoDate 校验真实日历日', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true)
    expect(isValidIsoDate('2026-02-29')).toBe(false)
    expect(isValidIsoDate('20261228')).toBe(false)
  })
})

describe('isoDate 日历计算', () => {
  it('北京时间今天：UTC 16 点后归属次日', () => {
    expect(todayBeijingIso(new Date('2026-12-27T16:30:00Z'))).toBe('2026-12-28')
    expect(todayBeijingIso(new Date('2026-12-28T01:00:00Z'))).toBe('2026-12-28')
    expect(todayBeijingIso(new Date('2026-12-27T15:59:59Z'))).toBe('2026-12-27')
  })

  it('步进跨月跨年', () => {
    expect(shiftIsoDate('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftIsoDate('2027-01-01', -1)).toBe('2026-12-31')
    expect(shiftIsoDate('bad', 1)).toBe('')
  })

  it('recentIsoDates 生成含末日的连续升序窗口', () => {
    expect(recentIsoDates('2026-12-03', 5)).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ])
    expect(recentIsoDates('2026-12-25', 1)).toEqual(['2026-12-25'])
    expect(recentIsoDates('bad', 5)).toEqual([])
    expect(recentIsoDates('2026-12-25', 0)).toEqual([])
  })
})
