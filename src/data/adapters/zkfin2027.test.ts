import { describe, expect, it } from 'vitest'
import { parseZkfin2027Index, parseZkfin2027Report } from './zkfin2027'

describe('parseZkfin2027Report', () => {
  it('保留字符串数值并解析完整报告结构', () => {
    const report = parseZkfin2027Report({
      header: {
        date: '2026-12-25',
        data_timepoint: '0941',
        run_id: '2026-12-25T0941-demo',
        rule_version: 'v1',
        config_effective_dates: { rules: '2026-12-23', exchanges: '2026-12-23' },
        config_sha256: { rules: 'abcdef1234567890', exchanges: 'fedcba0987654321' },
        raw_manifest_summary: '3 个文件, sha256=demo',
        generated_at: '2026-12-25T09:42:30+08:00',
      },
      totals: {
        total_assets_u: '1000.00',
        total_liabilities_u: '200.00',
        net_assets_u: '800.00',
        liabilities_pending: true,
        tokens: [
          { token: 'ada', quantity: '0.00910000', price_u: '0.130552', value_u: '0.00' },
          { token: 'btc', quantity: '1.5', price_u: '900.00', value_u: '1350.00' },
        ],
        unpriced: [{ token: 'unknown-token', quantity: '1' }, 'plain-token'],
      },
      liabilities: {
        items: [
          {
            name: 'CJH',
            kind: 'config',
            currency: 'usdt',
            amount: '15075.637',
            price_u: '0.999556',
            value_u: '15068.94',
            note: 'portfolio=CJH | column=ai_crypto_usdt',
          },
        ],
        total_u: '15068.94',
        pending: true,
      },
      self_service_balance: {
        exchange: 'ctp',
        account: 'ctp-demo',
        instrument_type: 'futures',
        source: 'trading-service/balance',
        endpoint: '/api/v1/exchange/balance',
        collected_at: '2026-12-25T09:42:19+08:00',
        ok: true,
        http_status: 200,
        code: 0,
        message: 'success',
        reason: null,
        error_kind: null,
        server_time_ms: 1700000000000,
        balances: [
          {
            currency: 'CNY',
            equity: '71505.345',
            available: '64030.14',
            margin_used: '3622.5',
            unrealized_pnl: '0',
            update_ms: null,
          },
        ],
      },
      pm_main_balance: {
        exchange: 'polymarket',
        account: 'pm_main',
        instrument_type: 'spot',
        source: 'trading-service/balance',
        endpoint: '/api/v1/exchange/balance',
        collected_at: '2026-12-25T16:54:30+08:00',
        ok: true,
        http_status: 200,
        code: 0,
        message: 'success',
        reason: null,
        error_kind: null,
        server_time_ms: 1798188871623,
        balances: [
          {
            currency: 'USDC',
            equity: '0',
            available: '0',
            margin_used: null,
            unrealized_pnl: null,
            update_ms: null,
          },
        ],
      },
    })

    expect(report.header.date).toBe('2026-12-25')
    expect(report.header.runId).toBe('2026-12-25T0941-demo')
    expect(report.header.configEffectiveDates.rules).toBe('2026-12-23')
    expect(report.totals.totalAssetsU).toBe('1000.00')
    expect(report.totals.liabilitiesPending).toBe(true)
    expect(report.totals.tokens).toHaveLength(2)
    expect(report.totals.tokens[0]).toEqual({
      token: 'ada',
      quantity: '0.00910000',
      priceU: '0.130552',
      valueU: '0.00',
    })
    expect(report.totals.unpriced).toEqual([
      { token: 'unknown-token', quantity: '1' },
      { token: 'plain-token', quantity: null },
    ])
    expect(report.liabilities.items[0].name).toBe('CJH')
    expect(report.liabilities.totalU).toBe('15068.94')
    expect(report.liabilities.pending).toBe(true)
    expect(report.selfServiceBalance?.ok).toBe(true)
    expect(report.selfServiceBalance?.httpStatus).toBe('200')
    expect(report.selfServiceBalance?.balances[0].equity).toBe('71505.345')
    expect(report.pmMainBalance?.exchange).toBe('polymarket')
    expect(report.pmMainBalance?.account).toBe('pm_main')
    expect(report.pmMainBalance?.instrumentType).toBe('spot')
    expect(report.pmMainBalance?.collectedAt).toBe('2026-12-25T16:54:30+08:00')
    expect(report.pmMainBalance?.balances).toEqual([
      {
        currency: 'USDC',
        equity: '0',
        available: '0',
        marginUsed: null,
        unrealizedPnl: null,
        updateMs: null,
      },
    ])
  })

  it('字段缺失或类型异常时不崩溃，缺失值归一为 null/空数组', () => {
    const report = parseZkfin2027Report({
      header: { config_effective_dates: 'bad', config_sha256: null },
      totals: { tokens: [null, 'bad', { token: 123, value_u: '0.00' }], unpriced: 'bad' },
      liabilities: { items: [{}, null], pending: 'yes' },
      self_service_balance: { ok: 'yes', balances: [null, { currency: 'CNY' }] },
      pm_main_balance: { ok: false, message: 'pm timeout', reason: 'upstream_timeout', balances: 'bad' },
    })
    expect(report.header.date).toBeNull()
    expect(report.header.configEffectiveDates).toEqual({})
    expect(report.totals.totalAssetsU).toBeNull()
    expect(report.totals.liabilitiesPending).toBe(false)
    expect(report.totals.tokens).toEqual([{ token: '123', quantity: null, priceU: null, valueU: '0.00' }])
    expect(report.totals.unpriced).toEqual([])
    expect(report.liabilities.items).toHaveLength(1)
    expect(report.liabilities.pending).toBe(false)
    expect(report.selfServiceBalance?.ok).toBeNull()
    expect(report.selfServiceBalance?.balances).toEqual([
      {
        currency: 'CNY',
        equity: null,
        available: null,
        marginUsed: null,
        unrealizedPnl: null,
        updateMs: null,
      },
    ])
    expect(report.pmMainBalance?.ok).toBe(false)
    expect(report.pmMainBalance?.message).toBe('pm timeout')
    expect(report.pmMainBalance?.reason).toBe('upstream_timeout')
    expect(report.pmMainBalance?.balances).toEqual([])
  })

  it('旧报告缺少 pm_main_balance 时为 null', () => {
    const report = parseZkfin2027Report({ header: { date: '2026-12-25' } })
    expect(report.pmMainBalance).toBeNull()
  })

  it('非对象输入返回空报告', () => {
    const report = parseZkfin2027Report(null)
    expect(report.header.date).toBeNull()
    expect(report.totals.tokens).toEqual([])
    expect(report.selfServiceBalance).toBeNull()
    expect(report.pmMainBalance).toBeNull()
    expect(report.accounts).toEqual([])
  })

  it('解析 accounts 字段；缺失/异常项容错', () => {
    const report = parseZkfin2027Report({
      accounts: [
        {
          source: 'chain',
          venue: 'ethereum',
          account: 'wallet-main',
          address: '0xabc',
          total_u: '1000.00',
          tokens: [{ token: 'btc', quantity: '0.01', price_u: '100000', value_u: '1000.00' }],
        },
        null,
        { source: 'cex', tokens: 'bad' },
      ],
    })
    expect(report.accounts).toHaveLength(2)
    expect(report.accounts[0]).toEqual({
      source: 'chain',
      venue: 'ethereum',
      account: 'wallet-main',
      address: '0xabc',
      totalU: '1000.00',
      tokens: [{ token: 'btc', quantity: '0.01', priceU: '100000', valueU: '1000.00' }],
    })
    expect(report.accounts[1]).toEqual({
      source: 'cex',
      venue: null,
      account: null,
      address: null,
      totalU: null,
      tokens: [],
    })
    expect(parseZkfin2027Report({ accounts: 'bad' }).accounts).toEqual([])
  })
})

describe('parseZkfin2027Index', () => {
  it('过滤非法日期、去重，并保留合法 latest', () => {
    expect(parseZkfin2027Index({
      dates: ['2026-12-25', 'bad', '2026-12-23', '2026-12-25', '20261224'],
      latest: '2026-12-25',
    })).toEqual({
      dates: ['2026-12-25', '2026-12-23'],
      latest: '2026-12-25',
    })
  })

  it('latest 缺失或不在清单中时回退最大日期', () => {
    expect(parseZkfin2027Index({ dates: ['2026-12-23', '2026-12-25'] })).toEqual({
      dates: ['2026-12-23', '2026-12-25'],
      latest: '2026-12-25',
    })
    expect(parseZkfin2027Index({ dates: [], latest: '2026-12-25' })).toEqual({
      dates: [],
      latest: '',
    })
    expect(parseZkfin2027Index(null)).toEqual({ dates: [], latest: '' })
  })
})
