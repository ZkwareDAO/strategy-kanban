import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import Zkfin2027Card from './Zkfin2027Card.vue'
import type { DashboardCard } from '@/services/dailyDashboard'
import type { Zkfin2027CardData } from '@/services/zkfin2027Card'

function cardData(overrides: Partial<Zkfin2027CardData> = {}): Zkfin2027CardData {
  return {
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
    netAssetsChangeU: -5904.35,
    netAssetsChangePct: -0.0077986718,
    trend: [
      { date: '2026-12-23', value: null },
      { date: '2026-12-24', value: 757096.87 },
      { date: '2026-12-25', value: 751192.52 },
    ],
    ...overrides,
  }
}

function readyCard(overrides: Partial<Zkfin2027CardData> = {}): DashboardCard<Zkfin2027CardData> {
  return { status: 'ready', hasData: true, data: cardData(overrides) }
}

const EChartStub = {
  name: 'EChartPanel',
  props: ['option', 'height'],
  template: '<div class="echart-stub" />',
}

function mountCard(card: DashboardCard<Zkfin2027CardData>) {
  return mount(Zkfin2027Card, {
    props: { card, day: '20261225' },
    global: {
      stubs: {
        RouterLink: { template: '<a class="router-link-stub"><slot /></a>' },
        EChartPanel: EChartStub,
      },
    },
  })
}

function metricValue(wrapper: ReturnType<typeof mountCard>, label: string): string {
  const metric = wrapper.findAll('.metric').find((node) => node.find('.metric-label').text() === label)
  return metric?.find('.metric-value').text() || ''
}

describe('Zkfin2027Card', () => {
  it('按当日 zkfin 结构展示五项指标（含日变动金额/%/未定价代币）与近 30 日曲线', () => {
    const wrapper = mountCard(readyCard())
    expect(wrapper.find('h2').text()).toBe('zkfin2027')
    expect(wrapper.text()).toContain('数据日期：2026-12-25')
    expect(wrapper.text()).toContain('数据时点：0941')
    expect(metricValue(wrapper, '总资产 (U)')).toBe('1,032,462.93')
    expect(metricValue(wrapper, '净资产 (U)')).toBe('751,192.52')
    expect(metricValue(wrapper, '总负债 (U)')).toBe('281,270.41')
    expect(metricValue(wrapper, '净资产日变动')).toBe('-5,904.35')
    expect(wrapper.find('.metric-value.negative').exists()).toBe(true)
    expect(wrapper.text()).toContain('-0.78%')
    expect(metricValue(wrapper, '未定价代币')).toBe('1')
    expect(wrapper.text()).toContain('近 30 个可用日净资产')
    expect(wrapper.find('.trend-block').attributes('data-point-count')).toBe('3')
    expect(wrapper.find('.trend-block').attributes('data-valid-count')).toBe('2')
    expect(wrapper.find('.echart-stub').exists()).toBe(true)
    expect(wrapper.text()).toContain('查看 zkfin2027 页')
    expect(wrapper.find('.router-link-stub').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('liabilities_pending')
    expect(wrapper.text()).not.toContain('无数据')
  })

  it('日变动为正时显示 + 金额/+% 并使用红涨样式', () => {
    const wrapper = mountCard(readyCard({ netAssetsChangeU: 1200.5, netAssetsChangePct: 0.0164 }))
    expect(metricValue(wrapper, '净资产日变动')).toBe('+1,200.50')
    expect(wrapper.find('.metric-value.positive').exists()).toBe(true)
    expect(wrapper.text()).toContain('+1.64%')
  })

  it('未定价代币为 0 时明确显示 0', () => {
    const wrapper = mountCard(readyCard({ unpricedCount: 0 }))
    expect(metricValue(wrapper, '未定价代币')).toBe('0')
  })

  it('折线图数据与有效点数一致（含 null 断点，不编造 0）', () => {
    const wrapper = mountCard(readyCard())
    const chart = wrapper.findComponent({ name: 'EChartPanel' })
    expect(chart.props('height')).toBe('86px')
    const option = chart.props('option') as { series: Array<{ data: Array<number | null> }> }
    expect(option.series[0].data).toEqual([null, 757096.87, 751192.52])
  })

  it('有效净资产点不足 2 个时显示占位文案不渲染图', () => {
    const onePoint = mountCard(readyCard({ trend: [{ date: '2026-12-25', value: 751192.52 }] }))
    expect(onePoint.find('.echart-stub').exists()).toBe(false)
    expect(onePoint.text()).toContain('可用数据不足')

    const noPoint = mountCard(readyCard({ trend: [] }))
    expect(noPoint.find('.echart-stub').exists()).toBe(false)
    expect(noPoint.text()).toContain('暂无趋势数据')
  })

  it('回退 latest 时明确标注所选日期与实际显示日期', () => {
    const wrapper = mountCard(readyCard({ requestedDate: '2026-12-21', fallback: true }))
    expect(wrapper.text()).toContain('所选 2026-12-21 无数据，当前显示最新日期 2026-12-25')
    expect(wrapper.text()).toContain('数据日期：2026-12-25')
  })

  it('liabilities_pending=true 时显示提示', () => {
    const wrapper = mountCard(readyCard({ liabilitiesPending: true }))
    expect(wrapper.text()).toContain('liabilities_pending = true')
  })

  it('无数据时显示空态占位，不编造数值', () => {
    const wrapper = mountCard({
      status: 'ready',
      hasData: true,
      data: cardData({
        available: false,
        displayDate: null,
        dataTimepoint: null,
        totalAssetsU: null,
        totalLiabilitiesU: null,
        netAssetsU: null,
        netAssetsChangeU: null,
        netAssetsChangePct: null,
        unpricedCount: 0,
        trend: [],
      }),
    })
    expect(wrapper.text()).toContain('暂无 zkfin2027 数据')
    expect(wrapper.text()).not.toContain('1,032,462.93')
    expect(wrapper.text()).not.toContain('数据日期：')
  })

  it('加载失败显示错误与重试，不抛错', async () => {
    const wrapper = mountCard({
      status: 'error',
      hasData: false,
      data: null,
      error: 'zkfin2027 索引读取失败',
    })
    expect(wrapper.text()).toContain('zkfin2027 索引读取失败')
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('数据文本转义渲染，无注入节点', () => {
    const wrapper = mountCard(readyCard({ dataTimepoint: '<img src=x onerror="window.__xss=1">' }))
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.html()).toContain('&lt;img src=x')
    expect(wrapper.text()).toContain('<img src=x onerror="window.__xss=1">')
  })
})
