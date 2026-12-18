import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AnalysisRiskPortfolio from './AnalysisRiskPortfolio.vue'
import type { ZkfinDebt, ZkfinPortfolio, ZkfinRiskWarning } from '@/models/zkfin'

const portfolios = [
  { portfolio: 'DEMO_B15', parentPortfolio: '量化', currency: 'USDT', valueOfUsdt: 120 },
  { portfolio: 'DEMO_F1', parentPortfolio: 'FIL', currency: 'FIL', valueOfUsdt: 80 },
] as ZkfinPortfolio[]
const debts = [
  { name: '借款 A', chName: '中文 A', columnName: '数字项目', currency: 'USDT', amount: -100 },
  { name: '借款 B', chName: '中文 B', columnName: '币本位', currency: 'BTC', amount: -0.2 },
] as ZkfinDebt[]
const risks = [
  { id: 'r1', category: 'asset', level: 'warning', content: '资产风险内容', rawMarkdown: '' },
  { id: 'r2', category: 'price', level: 'info', content: '价格风险内容', rawMarkdown: '' },
] as ZkfinRiskWarning[]

describe('zkfin 分析风险组合区', () => {
  it('风险按分类展示并保留原文', () => {
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: { analysis: null, risks, portfolios, previousPortfolios: [], debts },
    })
    expect(wrapper.text()).toContain('资产风险内容')
    expect(wrapper.text()).toContain('价格风险内容')
    expect(wrapper.text()).toContain('当日分析报告未产出')
  })

  it('分析字段为 null/空字符串时显示 —，不误显示 0', () => {
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: {
        analysis: {
          date: '2026-12-17', generatedAt: '', detailTriggered: false, detailThreshold: null,
          summary: { netAssets: null, netAssetsChange: null, chaserChange: null, optionsChange: null, debtsChange: null, text: '' },
          totals: {}, chaser: { market_value_change: '   ', principal: '' },
          options: null, riskPoints: [], markdown: '',
        },
        risks: [], portfolios: [], previousPortfolios: [], debts: [],
      },
    })
    expect(wrapper.text()).toContain('—')
    expect(wrapper.text()).not.toContain('0.00 U')
  })

  it('组合缺少 parent_portfolio 时禁用母组合筛选', () => {
    const legacyPortfolios = [
      { portfolio: 'DEMO_P', parentPortfolio: '', currency: 'USDT', valueOfUsdt: 120 },
    ] as ZkfinPortfolio[]
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: { analysis: null, risks: [], portfolios: legacyPortfolios, previousPortfolios: [], debts: [] },
    })
    const select = wrapper.get('select[aria-label="按母组合筛选"]')
    expect(select.attributes('disabled')).toBeDefined()
    expect(select.text()).toContain('无母组合字段')
    expect(wrapper.text()).toContain('DEMO_P')
  })

  it('组合搜索只保留匹配项，负债币种筛选同步汇总', async () => {
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: { analysis: null, risks: [], portfolios, previousPortfolios: [], debts },
    })
    await wrapper.get('input[aria-label="搜索组合"]').setValue('F1')
    expect(wrapper.text()).toContain('DEMO_F1')
    expect(wrapper.text()).not.toContain('DEMO_B15')

    await wrapper.get('select[aria-label="按币种筛选"]').setValue('BTC')
    expect(wrapper.text()).toContain('借款 B')
    expect(wrapper.text()).not.toContain('借款 A')
    expect(wrapper.text()).toContain('BTC')
  })
})
