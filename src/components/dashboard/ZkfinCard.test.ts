import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ZkfinCard from './ZkfinCard.vue'
import type { ZkfinCardData } from '@/services/dailyDashboard'

function cardData(overrides: Partial<ZkfinCardData> = {}): ZkfinCardData {
  return {
    date: '2026-12-17',
    totalAssets: 1200,
    netAssets: 800,
    totalDebts: 400,
    totalAssetsChange: null,
    totalAssetsChangePct: null,
    netAssetsChange: null,
    netAssetsChangePct: null,
    totalDebtsChange: null,
    totalDebtsChangePct: null,
    btcValue: null,
    ethValue: null,
    filValue: null,
    usdtValue: null,
    fiatValue: null,
    otherValue: null,
    chaserChange: null,
    optionsChange: null,
    riskCount: 3,
    analysisTriggered: false,
    updatedAt: '',
    trend: [],
    movers: [],
    summary: null,
    analysis: null,
    risks: [],
    ...overrides,
  }
}

function mountCard(data: ZkfinCardData) {
  return mount(ZkfinCard, {
    props: {
      card: { status: 'ready', hasData: true, data },
      day: '20261218',
    },
    global: {
      stubs: {
        EChartPanel: true,
        RouterLink: { template: '<a><slot /></a>' },
      },
    },
  })
}

describe('ZkfinCard', () => {
  it('风险读取失败时显示 — 与读取失败提示，不显示 0', () => {
    const wrapper = mountCard(cardData({
      riskCount: null,
      risksError: 'zkfin 数据读取失败：risk_warnings',
    }))
    expect(wrapper.text()).toContain('风险提示—读取失败')
    expect(wrapper.text()).not.toContain('风险提示0')
  })

  it('无分析时文案为分析未产出/未知而非仅总结', () => {
    const wrapper = mountCard(cardData())
    expect(wrapper.text()).toContain('分析未产出 / 未知')
    expect(wrapper.text()).not.toContain('仅总结')
  })
})
