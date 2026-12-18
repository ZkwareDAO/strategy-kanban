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
})
