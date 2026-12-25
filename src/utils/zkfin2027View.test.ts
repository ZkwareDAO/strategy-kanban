import { describe, expect, it } from 'vitest'
import {
  buildLiabilityBreakdown,
  buildTokenChartSlices,
  buildTokenShareRows,
  escapeHtml,
  formatMoneyText,
  formatSharePercent,
  liabilityKindLabel,
  shortTokenName,
  TOKEN_CHART_COLORS,
  OTHER_SLICE_COLOR,
} from './zkfin2027View'
import type { Zkfin2027Token } from '@/models/zkfin2027'

function token(name: string, value: string, extra: Partial<Zkfin2027Token> = {}): Zkfin2027Token {
  return {
    token: name,
    quantity: '1',
    priceU: value,
    valueU: value,
    ...extra,
  }
}

describe('zkfin2027View 格式化', () => {
  it('formatMoneyText 千分位且缺失为占位', () => {
    expect(formatMoneyText('1103924.34')).toBe('1,103,924.34')
    expect(formatMoneyText('0.00')).toBe('0.00')
    expect(formatMoneyText(null)).toBe('—')
    expect(formatMoneyText('bad')).toBe('—')
  })

  it('formatSharePercent 输出两位小数百分比', () => {
    expect(formatSharePercent(0.654321)).toBe('65.43%')
    expect(formatSharePercent(null)).toBe('—')
  })

  it('escapeHtml 转义危险字符；长代币名截断', () => {
    expect(escapeHtml('<img src=x onerror="1">')).toBe('&lt;img src=x onerror=&quot;1&quot;&gt;')
    expect(shortTokenName('btc')).toBe('btc')
    expect(shortTokenName('7wbsaevqow9hlsazpvcdnsqssd9urgmhh2eortaac3t1'))
      .toBe('7wbsae…c3t1')
  })
})

describe('buildTokenShareRows / buildTokenChartSlices', () => {
  it('占比以总资产为分母，零值行保留', () => {
    const { rows, total } = buildTokenShareRows([
      token('btc', '600.00'),
      token('eth', '300.00'),
      token('ada', '0.00'),
    ], '1000.00')
    expect(total).toBe(1000)
    expect(rows.map((row) => row.share)).toEqual([0.6, 0.3, 0])
    expect(rows[2]).toMatchObject({ token: 'ada', value: 0, valueU: '0.00' })
  })

  it('总资产缺失时回退代币价值合计', () => {
    const { rows, total } = buildTokenShareRows([
      token('btc', '600.00'),
      token('eth', '400.00'),
    ], null)
    expect(total).toBe(1000)
    expect(rows[0].share).toBe(0.6)
  })

  it('Top 8 + 其他，零值不参与图形且其他为剩余正价值合计', () => {
    const tokens = Array.from({ length: 11 }, (_, index) => token(`t${index + 1}`, String((11 - index) * 100)))
    tokens.push(token('zero', '0.00'))
    const { rows, total } = buildTokenShareRows(tokens, String(11 * 12 / 2 * 100))
    const slices = buildTokenChartSlices(rows, total)
    expect(slices).toHaveLength(9)
    expect(slices.slice(0, 8).map((slice) => slice.name)).toEqual([
      't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8',
    ])
    expect(slices[8]).toMatchObject({ name: '其他', fullName: '其他 3 个代币', value: 600, color: OTHER_SLICE_COLOR })
    expect(slices.slice(0, 8).map((slice) => slice.color)).toEqual([...TOKEN_CHART_COLORS])
    expect(slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1, 8)
    expect(slices.every((slice) => slice.value > 0)).toBe(true)
  })

  it('正价值代币不足 8 个时无「其他」；全为 0 时无图形', () => {
    const { rows, total } = buildTokenShareRows([
      token('btc', '600.00'),
      token('eth', '400.00'),
      token('ada', '0.00'),
    ], '1000.00')
    const slices = buildTokenChartSlices(rows, total)
    expect(slices.map((slice) => slice.name)).toEqual(['btc', 'eth'])

    const zero = buildTokenShareRows([token('ada', '0.00')], '0.00')
    expect(buildTokenChartSlices(zero.rows, zero.total)).toEqual([])
  })
})

describe('buildLiabilityBreakdown', () => {
  it('负余额单列，配置/债务负债 = total − 负余额，占比合计 100%', () => {
    const breakdown = buildLiabilityBreakdown({
      items: [
        { name: 'A', kind: 'config', currency: 'usdt', amount: '1', priceU: '1', valueU: '281270.41', note: null },
        { name: 'B', kind: 'negative_balance', currency: 'cny', amount: '1', priceU: '1', valueU: '4821.80', note: null },
        { name: 'C', kind: 'negative_balance', currency: 'usdt', amount: '1', priceU: '1', valueU: '66639.61', note: null },
      ],
      totalU: '352731.82',
      pending: false,
    }, null)
    expect(breakdown.total).toBeCloseTo(352731.82, 2)
    expect(breakdown.negativeTotal).toBeCloseTo(71461.41, 2)
    expect(breakdown.otherTotal).toBeCloseTo(281270.41, 2)
    expect(breakdown.negativeCount).toBe(2)
    expect(breakdown.otherCount).toBe(1)
    expect(breakdown.negativeShare! + breakdown.otherShare!).toBeCloseTo(1, 8)
  })

  it('liabilities.total_u 缺失时回退 totals 总负债，再回退明细合计', () => {
    const items = [
      { name: 'A', kind: 'config', currency: 'usdt', amount: '1', priceU: '1', valueU: '100.00', note: null },
      { name: 'B', kind: 'negative_balance', currency: 'usdt', amount: '1', priceU: '1', valueU: '20.00', note: null },
    ]
    expect(buildLiabilityBreakdown({ items, totalU: null, pending: false }, '150.00')).toMatchObject({
      total: 150,
      otherTotal: 130,
      negativeTotal: 20,
    })
    expect(buildLiabilityBreakdown({ items, totalU: null, pending: false }, null)).toMatchObject({
      total: 120,
      otherTotal: 100,
      negativeTotal: 20,
    })
  })

  it('负余额类型中文标签', () => {
    expect(liabilityKindLabel('negative_balance')).toBe('负余额')
    expect(liabilityKindLabel('config')).toBe('config')
    expect(liabilityKindLabel(null)).toBe('—')
  })
})
