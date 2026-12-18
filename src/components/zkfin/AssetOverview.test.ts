import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AssetOverview from './AssetOverview.vue'
import type { ZkfinDailyRow, ZkfinSummary } from '@/models/zkfin'

const summary: ZkfinSummary = {
  date: '2026-12-17',
  capturedAt: '',
  totalAssets: 500,
  netAssets: 800,
  totalDebts: 400,
  changes: {},
  currencyBreakdown: [],
  portfolioMovers: [],
  riskCount: null,
  riskWarningIds: [],
}

const row: ZkfinDailyRow = {
  date: '2026-12-17',
  totalAssets: null,
  netAssets: 800,
  totalDebts: 400,
  totalAssetsChange: null,
  totalAssetsChangePct: null,
  netAssetsChange: null,
  netAssetsChangePct: null,
  totalDebtsChange: null,
  totalDebtsChangePct: null,
  btcValue: 300,
  ethValue: 200,
  filValue: null,
  usdtValue: null,
  fiatValue: null,
  otherValue: null,
  chaserChange: null,
  optionsChange: null,
  riskCount: null,
  analysisTriggered: false,
  updatedAt: '',
}

describe('zkfin 资产总览', () => {
  it('当日总资产为空时回退 summary.totalAssets', () => {
    const wrapper = mount(AssetOverview, {
      props: {
        rows: [row],
        current: row,
        summary,
        currentDate: '2026-12-17',
        legacy: true,
      },
      global: { stubs: { EChartPanel: true } },
    })
    expect(wrapper.text()).toContain('500.00')
    // 占比分母限定为已映射币种合计，避免被误读为占总资产 100%。
    expect(wrapper.text()).toContain('按已映射币种合计')
    expect(wrapper.text()).toContain('真实库无日期索引')
  })

  it('asset-report 网络/5xx 错误显示区块错误并可重试', async () => {
    const wrapper = mount(AssetOverview, {
      props: {
        rows: [],
        current: null,
        summary: null,
        currentDate: '2026-12-17',
        assetError: 'zkfin 数据读取失败：/zk/portfolios/202612/20261217/daily-asset-report.md',
        legacy: true,
      },
      global: { stubs: { EChartPanel: true } },
    })
    expect(wrapper.text()).toContain('zkfin 数据读取失败')
    await wrapper.get('.block-error button').trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('YTD 基期只作用于年初至今行，7/30/90 日缺基期显示 —', () => {
    const ytdBase: ZkfinDailyRow = {
      ...row,
      date: '2025-12-30',
      totalAssets: 900,
      netAssets: 600,
      totalDebts: 300,
    }
    const wrapper = mount(AssetOverview, {
      props: {
        rows: [row],
        current: row,
        summary: null,
        currentDate: '2026-12-17',
        ytdBase,
        legacy: true,
      },
      global: { stubs: { EChartPanel: true } },
    })
    const rows = wrapper.findAll('.range-table tbody tr')
    expect(rows).toHaveLength(4)
    for (const index of [0, 1, 2]) {
      expect(rows[index].text()).not.toContain('+200.00')
      expect(rows[index].findAll('td')[1].text()).toBe('—')
    }
    expect(rows[3].text()).toContain('+200.00')
    expect(rows[3].text()).toContain('+33.33%')
  })

  it('区间加载中显示加载态，失败时显示区块错误并可重试', async () => {
    const loading = mount(AssetOverview, {
      props: {
        rows: [],
        current: row,
        summary: null,
        currentDate: '2026-12-17',
        seriesLoading: true,
        legacy: true,
      },
      global: { stubs: { EChartPanel: true } },
    })
    expect(loading.text()).toContain('区间数据加载中…')
    expect(loading.text()).toContain('趋势数据加载中…')

    const failed = mount(AssetOverview, {
      props: {
        rows: [],
        current: row,
        summary: null,
        currentDate: '2026-12-17',
        seriesError: 'range 500',
        ytdError: 'ytd 500',
        legacy: true,
      },
      global: { stubs: { EChartPanel: true } },
    })
    expect(failed.text()).toContain('range 500')
    expect(failed.text()).toContain('ytd 500')
    await failed.get('.block-error button').trigger('click')
    expect(failed.emitted('retry')).toHaveLength(1)
  })
})
