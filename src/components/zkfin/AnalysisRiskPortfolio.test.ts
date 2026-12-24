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

  it('风险提示内容与原文含换行标签时逐行渲染，无字面标签且脚本仅显示文本', () => {
    const lineRisks = [
      {
        id: 'r3', category: 'asset', level: 'warning',
        content: '主要资产风险提示：USDT<br/>ETH</br>BTC',
        rawMarkdown: '明细A<br />明细B<BR>明细C',
      },
      {
        id: 'r4', category: 'asset', level: 'warning',
        content: '<img src=x onerror=alert(1)><br><script>alert(2)</script>',
        rawMarkdown: '',
      },
    ] as ZkfinRiskWarning[]
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: { analysis: null, risks: lineRisks, portfolios: [], previousPortfolios: [], debts: [] },
    })
    const text = wrapper.text()
    expect(text).not.toContain('<br')
    expect(text).not.toContain('</br')
    expect(wrapper.html()).not.toContain('&lt;br')
    const summary = wrapper.findAll('.risk-item summary')
      .find((item) => item.text().includes('主要资产风险提示'))
    expect(summary?.findAll('br')).toHaveLength(2)
    const raw = wrapper.get('.risk-raw')
    expect(raw.findAll('br')).toHaveLength(2)
    expect(raw.text()).toBe('明细A明细B明细C')
    expect(wrapper.findAll('img')).toHaveLength(0)
    expect(wrapper.findAll('script')).toHaveLength(0)
    expect(text).toContain('<img src=x onerror=alert(1)>')
    expect(text).toContain('<script>alert(2)</script>')
  })

  it('legacy 风险 content 与 rawMarkdown 相同时只渲染一次并保留换行', () => {
    const content = '主要资产风险提示：btc今日余额 13.49<br/>eth今日余额 54.56</br>fil今日余额 423127.01'
    const legacyRisks = [
      {
        id: '主要资产风险提示', category: 'asset', level: '',
        content, rawMarkdown: content, sourcePart: 'part2',
      },
    ] as ZkfinRiskWarning[]
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: { analysis: null, risks: legacyRisks, portfolios: [], previousPortfolios: [], debts: [] },
    })
    const text = wrapper.text()
    expect(wrapper.findAll('.risk-raw')).toHaveLength(0)
    expect(text.split('主要资产风险提示').length - 1).toBe(1)
    expect(text.split('btc今日余额').length - 1).toBe(1)
    expect(text.split('eth今日余额').length - 1).toBe(1)
    expect(text).not.toContain('<br')
    expect(text).not.toContain('</br')
    expect(wrapper.html()).not.toContain('&lt;br')
    const summary = wrapper.get('.risk-item summary')
    expect(summary.findAll('br')).toHaveLength(2)
    expect(summary.text()).toContain('btc今日余额 13.49')
  })

  it('normalized 风险 rawMarkdown 与 content 不同时两段各自渲染', () => {
    const normalizedRisks = [
      {
        id: 'r9', category: 'asset', level: 'warning',
        content: '摘要第一行<br/>摘要第二行',
        rawMarkdown: '原始第一行</br>原始第二行',
        sourcePart: '',
      },
    ] as ZkfinRiskWarning[]
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: { analysis: null, risks: normalizedRisks, portfolios: [], previousPortfolios: [], debts: [] },
    })
    const raw = wrapper.get('.risk-raw')
    expect(raw.findAll('br')).toHaveLength(1)
    expect(raw.text()).toBe('原始第一行原始第二行')
    const summary = wrapper.get('.risk-item summary')
    expect(summary.findAll('br')).toHaveLength(1)
    expect(summary.text()).toBe('warning摘要第一行摘要第二行')
  })

  it('20261219 主要资产与 top5 风险条目各只显示一处且无字面 br', () => {
    const mainContent = 'btc今日余额 13.4909变动-0.0949价格 46902.9600</br> eth今日余额 54.5631变动-0.5133价格 1543.2000</br> fil今日余额 423127.0095变动 0.0000价格 0.4581</br> usdt今日余额 14079.0872变动 0.4288价格 1.0000</br> usdc今日余额 1143.4271变动 0.0000价格 1.0000</br> cny今日余额 177787.0900变动 0.0000价格 0.1351</br> hkd今日余额 823830.3100变动 0.0000价格 0.1282</br> usd今日余额 64998.5200变动 0.0000价格 1.0000</br> '
    const top5Content = 'usde今日变动 0.2592%</br> btc今日变动-0.6983%</br> eth今日变动-0.9320%</br> aleo今日变动 inf%</br> aicc今日变动 inf%</br> '
    const risks20261219 = [
      { id: '主要资产风险提示', category: 'asset', level: '', content: mainContent, rawMarkdown: mainContent, sourcePart: 'part2' },
      { id: 'top5资产变动风险提示', category: 'asset', level: '', content: top5Content, rawMarkdown: top5Content, sourcePart: 'part2' },
    ] as ZkfinRiskWarning[]
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: { analysis: null, risks: risks20261219, portfolios: [], previousPortfolios: [], debts: [] },
    })
    const text = wrapper.text()
    expect(wrapper.findAll('.risk-item')).toHaveLength(2)
    expect(wrapper.findAll('.risk-raw')).toHaveLength(0)
    expect(text.split('btc今日余额').length - 1).toBe(1)
    expect(text.split('usde今日变动').length - 1).toBe(1)
    expect(text).not.toContain('<br')
    expect(text).not.toContain('</br')
    expect(text).not.toContain('&lt;br')
    const summaries = wrapper.findAll('.risk-item summary')
    expect(summaries[0].findAll('br')).toHaveLength(7)
    expect(summaries[1].findAll('br')).toHaveLength(4)
  })

  it('分析总结、回撤说明与风险点文本中的换行按行渲染', () => {
    const analysis = {
      date: '2026-12-18', generatedAt: '', detailTriggered: true, detailThreshold: null,
      summary: {
        netAssets: null, netAssetsChange: null, chaserChange: null, optionsChange: null, debtsChange: null,
        text: '总结第一行\n总结第二行',
      },
      totals: {},
      chaser: { market_value_change: '1', drawdown_note: '回撤A</br>回撤B' },
      options: null,
      riskPoints: [{ type: 'price', asset: 'ETH', action: 'hold', price: 1, priceDiff: 0.1, text: '风险点A<br />风险点B' }],
      markdown: '',
    }
    const wrapper = mount(AnalysisRiskPortfolio, {
      props: { analysis, risks: [], portfolios: [], previousPortfolios: [], debts: [] },
    })
    expect(wrapper.get('.analysis-summary').findAll('br')).toHaveLength(1)
    expect(wrapper.get('.warning-copy').findAll('br')).toHaveLength(1)
    expect(wrapper.get('.analysis-risk-list').findAll('br')).toHaveLength(1)
    expect(wrapper.text()).not.toContain('<br')
    expect(wrapper.text()).not.toContain('</br')
    expect(wrapper.text()).toContain('总结第一行')
    expect(wrapper.text()).toContain('回撤A')
    expect(wrapper.text()).toContain('风险点A')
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
