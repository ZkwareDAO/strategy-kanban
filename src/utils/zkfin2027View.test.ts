import { describe, expect, it } from 'vitest'
import {
  accountDisplayName,
  buildAccountChartSlices,
  buildAccountTokenChart,
  buildAccountViews,
  buildTokenAccountDistribution,
  buildLiabilityBreakdown,
  buildTokenChartSlices,
  buildTokenHistoryDetail,
  buildTokenShareRows,
  buildTokenYesterdayChanges,
  computeQuantityChange,
  escapeHtml,
  formatDecimalText,
  formatMoneyText,
  formatQuantitySigned,
  formatQuantityValue,
  formatSharePercent,
  liabilityKindLabel,
  resolveTokenValueU,
  shortTokenName,
  splitRowsByMinValue,
  tokenChartLabel,
  tokenDisplayName,
  TOKEN_CHART_COLORS,
  OTHER_SLICE_COLOR,
} from './zkfin2027View'
import { parseZkfin2027Report } from '@/data/adapters/zkfin2027'
import type { Zkfin2027Account, Zkfin2027Token } from '@/models/zkfin2027'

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

  it('tokenDisplayName 短符号大写，超长地址保持原文', () => {
    expect(tokenDisplayName('btc')).toBe('BTC')
    expect(tokenDisplayName('usdt')).toBe('USDT')
    expect(tokenDisplayName('')).toBe('—')
    expect(tokenDisplayName(null)).toBe('—')
    expect(tokenDisplayName('7wbsaevqow9hlsazpvcdnsqssd9urgmhh2eortaac3t1'))
      .toBe('7wbsaevqow9hlsazpvcdnsqssd9urgmhh2eortaac3t1')
    expect(tokenChartLabel('eth')).toBe('ETH')
    expect(tokenChartLabel('7wbsaevqow9hlsazpvcdnsqssd9urgmhh2eortaac3t1')).toBe('7wbsae…c3t1')
  })

  it('formatDecimalText 千分位 + 最多 8 位小数，极小数不丢精度', () => {
    expect(formatDecimalText('443127.009526431724905801')).toBe('443,127.00952643')
    expect(formatDecimalText('6.45448512')).toBe('6.45448512')
    expect(formatDecimalText('49418')).toBe('49,418')
    expect(formatDecimalText('0.000000001')).toBe('0.000000001')
    expect(formatDecimalText('0')).toBe('0')
    expect(formatDecimalText(null)).toBe('—')
    expect(formatDecimalText('bad')).toBe('bad')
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
      'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8',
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
    expect(slices.map((slice) => slice.name)).toEqual(['BTC', 'ETH'])

    const zero = buildTokenShareRows([token('ada', '0.00')], '0.00')
    expect(buildTokenChartSlices(zero.rows, zero.total)).toEqual([])
  })

  it('切片携带代币数量，「其他」合并切片数量为空', () => {
    const many = Array.from({ length: 10 }, (_, index) =>
      token(`t${index + 1}`, String((10 - index) * 100), { quantity: String(index + 1) }))
    const { rows, total } = buildTokenShareRows(many, String(10 * 11 / 2 * 100))
    const slices = buildTokenChartSlices(rows, total)
    expect(slices[0].name).toBe('T1')
    expect(slices[0].quantity).toBe('1')
    expect(slices[8]).toMatchObject({ name: '其他', quantity: null })
  })
})

describe('resolveTokenValueU', () => {
  it('value_u 存在时优先采用', () => {
    expect(resolveTokenValueU(token('btc', '301830.16', { quantity: '6.25', priceU: '48286' })))
      .toBe(301830.16)
  })

  it('缺 value_u 时按 数量×价格 换算，不得用数量充 U', () => {
    expect(resolveTokenValueU({ token: 'fil', quantity: '423126', priceU: '0.4', valueU: null }))
      .toBeCloseTo(169250.4, 1)
  })

  it('数量或价格缺失时按缺失处理', () => {
    expect(resolveTokenValueU({ token: 'x', quantity: null, priceU: '1', valueU: null })).toBeNull()
    expect(resolveTokenValueU({ token: 'x', quantity: '10', priceU: null, valueU: null })).toBeNull()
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

describe('r5 <10U 过滤与分账号视图', () => {
  it('splitRowsByMinValue 按 <10 隐藏，10.00 保留、缺失值保留', () => {
    const rows = [
      { name: 'tiny', value: 9.99 },
      { name: 'ten', value: 10 },
      { name: 'zero', value: 0 },
      { name: 'missing', value: null },
      { name: 'big', value: 100 },
    ]
    const { visible, hiddenCount } = splitRowsByMinValue(rows)
    expect(hiddenCount).toBe(2)
    expect(visible.map((row) => row.name)).toEqual(['ten', 'missing', 'big'])
  })

  it('buildAccountViews 按 total_u 降序、账号内代币降序并隐藏 <10U', () => {
    const accounts: Zkfin2027Account[] = [
      {
        source: 'cex',
        venue: 'binance',
        account: 'small',
        address: null,
        totalU: '50.00',
        tokens: [
          { token: 'eth', quantity: '1', priceU: '40', valueU: '40.00' },
          { token: 'tiny', quantity: '1', priceU: '5', valueU: '5.00' },
          { token: 'btc', quantity: '1', priceU: '5', valueU: '5.00' },
        ],
      },
      {
        source: 'chain',
        venue: 'ethereum',
        account: 'big',
        address: '0xabc',
        totalU: '200.00',
        tokens: [
          { token: 'usdt', quantity: '150', priceU: '1', valueU: '150.00' },
          { token: 'usdc', quantity: '50', priceU: '1', valueU: '50.00' },
        ],
      },
      {
        source: 'bank',
        venue: null,
        account: 'empty',
        address: null,
        totalU: null,
        tokens: [],
      },
    ]
    const views = buildAccountViews(accounts, '250.00')
    expect(views.map((view) => view.account)).toEqual(['big', 'small', 'empty'])
    expect(views[0]).toMatchObject({ total: 200, share: 0.8, hiddenTokenCount: 0 })
    expect(views[0].visibleTokens.map((row) => row.token)).toEqual(['usdt', 'usdc'])
    expect(views[1]).toMatchObject({ total: 50, share: 0.2, hiddenTokenCount: 2 })
    expect(views[1].visibleTokens.map((row) => row.token)).toEqual(['eth'])
    expect(views[2]).toMatchObject({ total: null, share: null, visibleTokens: [], hiddenTokenCount: 0 })
    expect(accountDisplayName(accounts[0])).toBe('cex / binance / small')
    expect(accountDisplayName(accounts[2])).toBe('bank / empty')
    expect(formatQuantityValue(6.45448512)).toBe('6.45448512')
    expect(formatQuantityValue(null)).toBe('—')
  })

  it('buildAccountChartSlices：Top 8 + 其他，零余额不参与且占比合计 100%', () => {
    const accounts: Zkfin2027Account[] = Array.from({ length: 11 }, (_, index) => ({
      source: 'cex',
      venue: 'binance',
      account: `acct${index + 1}`,
      address: null,
      totalU: String((11 - index) * 100),
      tokens: [],
    }))
    accounts.push({
      source: 'bank',
      venue: null,
      account: 'zero',
      address: null,
      totalU: '0.00',
      tokens: [],
    })
    const views = buildAccountViews(accounts, String((11 * 12 / 2) * 100))
    const slices = buildAccountChartSlices(views)
    expect(slices).toHaveLength(9)
    expect(slices.slice(0, 8).map((slice) => slice.name)).toEqual([
      'cex / binance / acct1',
      'cex / binance / acct2',
      'cex / binance / acct3',
      'cex / binance / acct4',
      'cex / binance / acct5',
      'cex / binance / acct6',
      'cex / binance / acct7',
      'cex / binance / acct8',
    ])
    expect(slices[8]).toMatchObject({ name: '其他', fullName: '其他 3 个账号', value: 600, color: OTHER_SLICE_COLOR })
    expect(slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1, 8)
    expect(slices.every((slice) => slice.value > 0)).toBe(true)
    expect(buildAccountChartSlices(buildAccountViews([accounts[11]], '0'))).toEqual([])
  })

  it('buildAccountTokenChart：Top8 取 ≥10U，<10U 隐藏并并入其他、占比合计 100%', () => {
    const tokens = [
      ...Array.from({ length: 10 }, (_, index) => token(`t${index + 1}`, String((10 - index) * 20))),
      token('small', '5.00'),
      token('zero', '0.00'),
    ]
    const { rows } = buildTokenShareRows(tokens, String(1105))
    const chart = buildAccountTokenChart(rows, '1105.00')
    expect(chart.hiddenCount).toBe(2)
    expect(chart.slices.slice(0, 8).map((slice) => slice.name)).toEqual([
      'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8',
    ])
    expect(chart.slices[0].quantity).toBe('1')
    expect(chart.slices[8]).toMatchObject({
      name: '其他',
      fullName: '其他 3 个代币',
      value: 65,
      quantity: null,
      color: OTHER_SLICE_COLOR,
    })
    expect(chart.slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1, 8)
    expect(chart.slices.every((slice) => slice.value >= 10)).toBe(true)
    expect(buildAccountTokenChart([], '100')).toEqual({ slices: [], hiddenCount: 0 })
  })
})

describe('buildTokenAccountDistribution', () => {
  function account(index: number, value: string | null, token = 'btc'): Zkfin2027Account {
    return {
      source: index % 2 === 0 ? 'cex' : 'chain',
      venue: index % 2 === 0 ? 'binance' : 'ethereum',
      account: `acct${index}`,
      address: index % 2 === 0 ? null : `0x${index}`,
      totalU: value,
      tokens: value === null ? [] : [{ token, quantity: String(index), priceU: '1', valueU: value }],
    }
  }

  it('按账号汇总 token 数量/价值/占比，分母为命中账号 value_u 合计', () => {
    const accounts = [
      account(0, '300.00'),
      account(1, '100.00'),
      account(2, '600.00'),
      account(3, '50.00', 'eth'),
    ]
    const dist = buildTokenAccountDistribution(accounts, 'btc')
    expect(dist.holderCount).toBe(3)
    expect(dist.total).toBe(1000)
    expect(dist.holdings.map((item) => item.label)).toEqual([
      'cex / binance / acct2',
      'cex / binance / acct0',
      'chain / ethereum / acct1',
    ])
    expect(dist.holdings[0]).toMatchObject({ quantity: '2', valueU: '600.00', value: 600, share: 0.6 })
    expect(dist.holdings[1]).toMatchObject({ quantity: '0', valueU: '300.00', value: 300, share: 0.3 })
    expect(dist.holdings[2].share).toBeCloseTo(0.1, 8)
    expect(dist.slices).toHaveLength(3)
    expect(dist.slices[0]).toMatchObject({ quantity: '2' })
    expect(dist.slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1, 8)
  })

  it('账号超过 7 个时环图 Top7 + 其他，零价值账号只进明细不进图', () => {
    const accounts = Array.from({ length: 9 }, (_, index) => account(index, String((9 - index) * 100)))
    accounts.push(account(20, '0.00'))
    const dist = buildTokenAccountDistribution(accounts, 'btc')
    expect(dist.holderCount).toBe(10)
    expect(dist.holdings).toHaveLength(10)
    expect(dist.slices).toHaveLength(8)
    expect(dist.slices.slice(0, 7).map((slice) => slice.name)).toEqual([
      'cex / binance / acct0', 'chain / ethereum / acct1', 'cex / binance / acct2',
      'chain / ethereum / acct3', 'cex / binance / acct4', 'chain / ethereum / acct5',
      'cex / binance / acct6',
    ])
    expect(dist.slices[7]).toMatchObject({ name: '其他', fullName: '其他 2 个账号', value: 300, color: OTHER_SLICE_COLOR })
    expect(dist.holdings.at(-1)).toMatchObject({ value: 0, share: 0 })
    expect(dist.slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1, 8)
  })

  it('无账号命中 / accounts 为空时返回空分布', () => {
    expect(buildTokenAccountDistribution([], 'btc')).toEqual({ holdings: [], slices: [], holderCount: 0, total: null })
    const dist = buildTokenAccountDistribution([account(0, '100.00', 'eth')], 'btc')
    expect(dist).toEqual({ holdings: [], slices: [], holderCount: 0, total: null })
  })
})

describe('r5 代币历史变化', () => {
  function reportWith(tokens: Array<{ token: string; quantity: string; value: string }>) {
    return parseZkfin2027Report({
      header: { date: '2026-12-25' },
      totals: {
        tokens: tokens.map((item) => ({
          token: item.token,
          quantity: item.quantity,
          price_u: '1',
          value_u: item.value,
        })),
      },
    })
  }

  it('computeQuantityChange / formatQuantitySigned', () => {
    expect(computeQuantityChange('12', '10')).toEqual({ current: 12, previous: 10, delta: 2, pct: 0.2 })
    expect(computeQuantityChange('5', '0')).toEqual({ current: 5, previous: 0, delta: 5, pct: null })
    expect(computeQuantityChange(null, '10')).toEqual({ current: null, previous: 10, delta: null, pct: null })
    expect(formatQuantitySigned(2)).toBe('+2')
    expect(formatQuantitySigned(-0.5)).toBe('-0.5')
    expect(formatQuantitySigned(0)).toBe('0')
    expect(formatQuantitySigned(null)).toBe('—')
  })

  it('buildTokenHistoryDetail 计算上一可用日与窗口最早日变化并标注可用天数', () => {
    const reports = {
      '2026-12-23': reportWith([{ token: 'btc', quantity: '8', value: '800' }]),
      '2026-12-24': reportWith([{ token: 'btc', quantity: '10', value: '1000' }]),
      '2026-12-25': reportWith([{ token: 'btc', quantity: '12', value: '1300' }]),
    }
    const detail = buildTokenHistoryDetail({
      token: 'btc',
      currentReport: reports['2026-12-25'],
      reportsByDate: reports,
      validDates: ['2026-12-23', '2026-12-24', '2026-12-25'],
    })
    expect(detail).toMatchObject({
      availableDays: 3,
      limitedHistory: true,
      previousDate: '2026-12-24',
      earliestDate: '2026-12-23',
    })
    expect(detail.previousChange).toMatchObject({ delta: 2, pct: 0.2 })
    expect(detail.previousValueChange).toBe(300)
    expect(detail.windowChange).toMatchObject({ delta: 4, pct: 0.5 })
  })

  it('无历史或历史不足时返回空变化，不编造', () => {
    const current = reportWith([{ token: 'btc', quantity: '12', value: '1300' }])
    const single = buildTokenHistoryDetail({
      token: 'btc',
      currentReport: current,
      reportsByDate: { '2026-12-25': current },
      validDates: ['2026-12-25'],
    })
    expect(single).toMatchObject({ availableDays: 1, limitedHistory: true, previousDate: null, earliestDate: null })
    expect(single.previousChange.delta).toBeNull()
    expect(single.windowChange.delta).toBeNull()

    const missingToken = buildTokenHistoryDetail({
      token: 'eth',
      currentReport: current,
      reportsByDate: { '2026-12-24': reportWith([]), '2026-12-25': current },
      validDates: ['2026-12-24', '2026-12-25'],
    })
    expect(missingToken.previousChange.delta).toBeNull()
    expect(missingToken.windowChange.delta).toBeNull()
  })
})

describe('buildTokenYesterdayChanges', () => {
  it('无昨日持仓返回空 map；按数量计算 delta/pct 并忽略昨日缺失代币', () => {
    const { rows } = buildTokenShareRows([
      token('btc', '120', { quantity: '12' }),
      token('eth', '40', { quantity: '4' }),
      token('new', '5', { quantity: '5' }),
    ], '200')
    expect(buildTokenYesterdayChanges(rows, null).size).toBe(0)
    const changes = buildTokenYesterdayChanges(rows, [
      token('btc', '100', { quantity: '10' }),
      token('eth', '40', { quantity: '4' }),
      token('old', '10', { quantity: '1' }),
    ])
    expect(changes.get('btc')).toEqual({ delta: 2, pct: 0.2 })
    expect(changes.get('eth')).toEqual({ delta: 0, pct: 0 })
    expect(changes.has('new')).toBe(false)
    expect(changes.has('old')).toBe(false)
  })
})
