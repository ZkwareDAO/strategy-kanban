import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import Zkfin2027 from './Zkfin2027.vue'
import { parseZkfin2027Report } from '@/data/adapters/zkfin2027'

const repository = vi.hoisted(() => ({
  getReport: vi.fn(),
  clearCache: vi.fn(),
  probeAvailableDates: vi.fn(),
}))

vi.mock('@/data/repository/zkfin2027Repository', () => ({
  zkfin2027Repository: repository,
}))

// 默认日期（无 ?date= 时）固定为北京时间 2026-12-25，避免用例随真实日期漂移
vi.mock('@/utils/isoDate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/isoDate')>()),
  todayBeijingIso: () => '2026-12-25',
}))

const EChartStub = {
  name: 'EChartPanel',
  props: ['option', 'height'],
  template: '<div class="echart-stub" />',
}

const DateStepperStub = {
  name: 'DateStepper',
  props: ['modelValue', 'enabledDates'],
  emits: ['update:modelValue'],
  template: '<div class="date-stepper-stub">{{ modelValue }}</div>',
}

const wrappers: VueWrapper[] = []
let testRouter: ReturnType<typeof createRouter> | null = null

const TOP_TOKENS: Array<[string, string, string, string]> = [
  ['btc', '6.45448512', '49418', '318967.75'],
  ['fil', '443127.009526431724905801', '0.443462', '196509.99'],
  ['max', '29196.710548', '5.6718', '165597.90'],
  ['eth', '98.587421304890389271', '1564.3', '154220.30'],
  ['hkd', '823830.31', '0.1282', '105615.05'],
  ['usd', '64998.52', '1', '64998.52'],
  ['cny', '213477.71', '0.1351', '28840.84'],
  ['usdt', '28037.51443673', '0.999556', '28025.07'],
]

const OTHER_TOKENS: Array<[string, string, string, string]> = [
  ['sol', '270.216092633', '61.32', '16569.65'],
  ['jlp', '3328.071684', '3.37', '11215.60'],
  ['uni', '100', '80', '7990.00'],
  ['doge', '20000', '0.2681835', '5353.68'],
  ['ten', '10', '1', '10.00'],
  ['tiny', '1', '9.99', '9.99'],
]

function rawReport() {
  const zeroTokens = Array.from({ length: 22 }, (_, index) => ({
    token: index === 0 ? 'ada' : `zero${index}`,
    quantity: index === 0 ? '0.00910000' : '0',
    price_u: index === 0 ? '0.130552' : '0',
    value_u: '0.00',
  }))
  const configItems = [
    { name: 'CJH', kind: 'config', currency: 'usdt', amount: '15075.637', price_u: '0.999556', value_u: '15068.94', note: 'portfolio=CJH' },
    ...Array.from({ length: 18 }, (_, index) => ({
      name: `CFG${index + 1}`,
      kind: 'config',
      currency: 'usdt',
      amount: '10000',
      price_u: '1',
      value_u: '10000.00',
      note: `note ${index + 1}`,
    })),
    { name: 'LAST', kind: 'config', currency: 'fil', amount: '194000', price_u: '0.4443375', value_u: '86201.47', note: 'last config' },
  ]
  const negativeItems = [
    { name: 'bank/bank_assets/蔡庆丰', kind: 'negative_balance', currency: 'cny', amount: '35690.62', price_u: '0.1351', value_u: '4821.80', note: '负余额绝对值计入负债;原始数量=-35690.62' },
    { name: 'chain/ethereum/eth_wallet_main', kind: 'negative_balance', currency: 'usdc', amount: '10157.894473', price_u: '0.999791', value_u: '10155.77', note: '负余额绝对值计入负债;原始数量=-10157.894473' },
    { name: 'chain/ethereum/eth_wallet_main', kind: 'negative_balance', currency: 'usdt', amount: '56508.928336', price_u: '0.999556', value_u: '56483.84', note: '负余额绝对值计入负债;原始数量=-56508.928336' },
  ]
  return {
    header: {
      date: '2026-12-25',
      data_timepoint: '0941',
      run_id: '2026-12-25T0941-a3fb05',
      rule_version: 'v1',
      config_effective_dates: { bank_assets: '2026-12-25', chains: '2026-12-25', rules: '2026-12-23' },
      config_sha256: {
        bank_assets: '7f5fda3d3f778c327bc7ad7dccb6d67f47aac0889a799a703c2b37795d5dbf9e',
        chains: '57d2d5740fe05329a23dfdeef42d0665392359d7bfae3cd859ec5e6cb38d6a06',
        rules: '22694a55f752219ecbd7f05508ed06125ae05627b54c05f2b728c8391ff7c269',
      },
      raw_manifest_summary: '3 个文件, sha256=5573ae87731f5f82b045db3c0f706cf02013f326164cf1a0ae0817ca75e2c54e',
      generated_at: '2026-12-25T13:36:05+08:00',
    },
    totals: {
      total_assets_u: '1103924.34',
      total_liabilities_u: '352731.82',
      net_assets_u: '751192.52',
      liabilities_pending: false,
      tokens: [
        ...[...TOP_TOKENS, ...OTHER_TOKENS].map(([token, quantity, priceU, valueU]) => ({
          token,
          quantity,
          price_u: priceU,
          value_u: valueU,
        })),
        ...zeroTokens,
      ],
      unpriced: [{ token: '7wbsaevqow9hlsazpvcdnsqssd9urgmhh2eortaac3t1', quantity: '1' }],
    },
    liabilities: {
      items: [...configItems, ...negativeItems],
      total_u: '352731.82',
      pending: false,
    },
    self_service_balance: {
      exchange: 'ctp',
      account: 'ctp-cqf',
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
    accounts: [] as Array<Record<string, unknown>>,
  }
}

function makeReport(mutate?: (raw: ReturnType<typeof rawReport>) => void) {
  const raw = rawReport()
  mutate?.(raw)
  return parseZkfin2027Report(raw)
}

function emptyReport() {
  return parseZkfin2027Report({})
}

async function mountPage(path = '/zkfin2027') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/zkfin2027', name: 'Zkfin2027', component: { template: '<div />' } }],
  })
  await router.push(path)
  await router.isReady()
  testRouter = router
  const wrapper = mount(Zkfin2027, {
    global: {
      plugins: [router],
      stubs: { EChartPanel: EChartStub, DateStepper: DateStepperStub },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  await flushPromises()
  return wrapper
}

function emitDate(date: string) {
  const stepper = wrappers[wrappers.length - 1]?.findComponent({ name: 'DateStepper' })
  stepper?.vm.$emit('update:modelValue', date)
}

function mockReady(report = makeReport()) {
  repository.getReport.mockResolvedValue({ value: report, status: 'ok' })
}

/** 只保留指定日期有报告，其余日期按 404 缺失返回 */
function mockReports(reports: Record<string, ReturnType<typeof makeReport>>) {
  repository.getReport.mockImplementation(async (date: string) => (
    reports[date]
      ? { value: reports[date], status: 'ok' as const }
      : { value: null, status: 'missing' as const }
  ))
}

beforeEach(() => {
  // W65：默认探测结果为空（无可用日），需要特定可用日的用例自行覆盖
  repository.probeAvailableDates.mockImplementation(async () => [] as string[])
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  testRouter = null
  vi.clearAllMocks()
})

describe('Zkfin2027 页面 r3 排版', () => {
  it('顶部工具条只放标题/日期/时点，首屏 hero 展示总资产/总负债/净资产', async () => {
    mockReady()
    const wrapper = await mountPage()

    expect(repository.getReport).toHaveBeenCalledWith('2026-12-25')
    expect(wrapper.find('.date-stepper-stub').text()).toBe('20261225')
    const toolbar = wrapper.find('.top-toolbar')
    expect(toolbar.text()).toContain('zkfin2027')
    expect(toolbar.text()).toContain('数据日期')
    expect(toolbar.text()).toContain('2026-12-25')
    expect(toolbar.text()).toContain('数据时点')
    expect(toolbar.text()).toContain('0941')
    expect(toolbar.text()).not.toContain('2026-12-25T0941-a3fb05')
    expect(toolbar.text()).not.toContain('run_id')
    expect(toolbar.text()).not.toContain('raw_manifest')
    expect(toolbar.text()).not.toContain('config_sha')

    const hero = wrapper.find('.hero')
    expect(hero.find('[data-metric="total-assets"]').text()).toBe('1,103,924.34')
    expect(hero.find('[data-metric="total-liabilities"]').text()).toBe('352,731.82')
    expect(hero.find('[data-metric="net-assets"]').text()).toBe('751,192.52')
    expect(wrapper.find('[data-metric="liabilities-total"]').text()).toBe('352,731.82')
    expect(hero.text()).not.toContain('liabilities_pending')

    // 报告信息全部在页面最底部、默认折叠
    const details = wrapper.find('.report-details')
    expect(details.exists()).toBe(true)
    expect(details.attributes('open')).toBeUndefined()
    expect(details.text()).toContain('2026-12-25T0941-a3fb05')
    expect(details.text()).toContain('v1')
    expect(details.text()).toContain('2026-12-25T13:36:05+08:00')
    expect(details.text()).toContain('3 个文件, sha256=5573ae87731f5f82')
    expect(details.text()).toContain('7f5fda3d3f77')
    expect(details.text()).not.toContain('7f5fda3d3f778c327bc7ad7dccb6d67f47aac0889a799a703c2b37795d5dbf9e')

    const html = wrapper.html()
    expect(html.indexOf('分代币构成')).toBeLessThan(html.indexOf('报告信息与配置'))
    expect(html.indexOf('报告信息与配置')).toBeGreaterThan(html.indexOf('其他余额'))

    await wrapper.find('.link-btn').trigger('click')
    expect(wrapper.find('.report-details').text()).toContain(
      '7f5fda3d3f778c327bc7ad7dccb6d67f47aac0889a799a703c2b37795d5dbf9e',
    )
  })

  it('liabilities_pending=true 提示位于 hero 总览内', async () => {
    mockReady(makeReport((raw) => {
      raw.totals.liabilities_pending = true
      raw.liabilities.pending = true
    }))
    const wrapper = await mountPage()
    expect(wrapper.find('.hero').text()).toContain('liabilities_pending = true')
    expect(wrapper.find('.liabilities-panel').text()).toContain('liabilities.pending = true')
  })

  it('分代币环形图 Top 8+其他，与表格数据一致，图例含价值与占比', async () => {
    mockReady()
    const wrapper = await mountPage()
    const chart = wrapper.findComponent({ name: 'EChartPanel' })
    expect(chart.exists()).toBe(true)
    const option = chart.props('option') as {
      series: Array<{ type: string; data: Array<{ name: string; value: number }> }>
      tooltip: { formatter: (params: unknown) => string }
    }
    expect(option.series[0].type).toBe('pie')
    expect(option.series[0].data).toHaveLength(9)
    expect(option.series[0].data.map((item) => item.name)).toEqual([
      'BTC', 'FIL', 'MAX', 'ETH', 'HKD', 'USD', 'CNY', 'USDT', '其他',
    ])
    expect(option.series[0].data.reduce((sum, item) => sum + item.value, 0)).toBeCloseTo(1103924.34, 2)
    expect(option.series[0].data[8].value).toBeCloseTo(41148.92, 2)
    const tooltip = option.tooltip.formatter({ dataIndex: 0 })
    expect(tooltip).toContain('BTC')
    expect(tooltip).toContain('价值 U：318,967.75')
    expect(tooltip).toContain('占比：28.89%')

    const legendItems = wrapper.findAll('.legend-item')
    expect(legendItems).toHaveLength(9)
    expect(legendItems[0].text()).toContain('BTC')
    expect(legendItems[0].text()).toContain('318,967.75')
    expect(legendItems[0].text()).toContain('28.89%')
    expect(legendItems[8].text()).toContain('其他')
    expect(legendItems[8].text()).toContain('41,148.92')
    // 总资产已在 hero 展示，环形图中心不再重复
    expect(wrapper.find('.composition-panel .chart-center').exists()).toBe(false)

    // 合计卡已移除；34 行明细默认折叠
    expect(wrapper.find('.composition-total').exists()).toBe(false)
    const tokenDetails = wrapper.find('details.token-details')
    expect(tokenDetails.exists()).toBe(true)
    expect(tokenDetails.attributes('open')).toBeUndefined()
    expect(tokenDetails.find('summary').text()).toContain('分代币明细（36 项）')
    expect(tokenDetails.find('summary').text()).toContain('点击展开 / 收起代币明细表')
    expect(tokenDetails.find('.token-table').exists()).toBe(true)
  })

  it('分代币表折叠可展开；<10U 行隐藏并提示数量，10.00 保留，合计行仍为总资产', async () => {
    mockReady()
    const wrapper = await mountPage()
    const details = wrapper.find('details.token-details')
    expect(details.attributes('open')).toBeUndefined()
    await details.find('summary').trigger('click')
    if (!(details.element as HTMLDetailsElement).open) {
      ;(details.element as HTMLDetailsElement).open = true
    }
    expect((details.element as HTMLDetailsElement).open).toBe(true)

    const rows = () => wrapper.findAll('.token-table tbody tr')
    expect(rows()).toHaveLength(13)
    const tokensShown = rows().map((row) => row.findAll('td')[0].text())
    expect(tokensShown).not.toContain('ADA')
    expect(tokensShown).not.toContain('TINY')
    expect(tokensShown).toContain('TEN')
    expect(details.find('.hidden-hint').text()).toBe('已隐藏 23 项（价值 <10U）')

    const firstRowCells = () => rows()[0].findAll('td').map((cell) => cell.text())
    expect(firstRowCells()).toEqual(['BTC', '6.45448512', '0', '49,418', '318,967.75', '28.89%', '查看明细'])
    expect(rows()[0].find('.share-bar-fill').attributes('style')).toContain('width: 28.89%')
    const tenRow = rows().find((row) => row.findAll('td')[0].text() === 'TEN')
    expect(tenRow?.findAll('td')[4].text()).toBe('10.00')

    const totalRow = wrapper.find('.token-table tfoot tr')
    expect(totalRow.findAll('th,td').map((cell) => cell.text())).toEqual([
      '合计', '—', '—', '—', '1,103,924.34', '100.00%', '',
    ])
    expect(wrapper.find('[data-metric="token-total"]').text()).toBe('1,103,924.34')

    await wrapper.find('.sort-btn').trigger('click')
    expect(wrapper.find('.sort-btn').text()).toContain('↑')
    expect(firstRowCells()[0]).toBe('TEN')
    expect(firstRowCells()[4]).toBe('10.00')
    expect(details.find('.hidden-hint').text()).toBe('已隐藏 23 项（价值 <10U）')

    await wrapper.find('.sort-btn').trigger('click')
    expect(firstRowCells()[0]).toBe('BTC')
    expect(wrapper.find('th[aria-sort="descending"]').exists()).toBe(true)

    const collapseBtn = details.find('.details-foot .details-collapse-btn')
    expect(collapseBtn.exists()).toBe(true)
    expect(collapseBtn.text()).toBe('收起代币明细表 ↑')
    await collapseBtn.trigger('click')
    expect((details.element as HTMLDetailsElement).open).toBe(false)
  })

  it('昨日余额变化列：正红负绿、无对比占位，变动过的代币排前面', async () => {
    const report25 = makeReport()
    const report24 = makeReport((raw) => {
      raw.header.date = '2026-12-24'
      const sol = raw.totals.tokens.find((token) => token.token === 'sol')!
      sol.quantity = '200'
      const ten = raw.totals.tokens.find((token) => token.token === 'ten')!
      ten.quantity = '20'
    })
    mockReports({ '2026-12-24': report24, '2026-12-25': report25 })
    const wrapper = await mountPage()
    await flushPromises()
    await flushPromises()
    const rows = () => wrapper.findAll('.token-table tbody tr')
    expect(rows().map((row) => row.findAll('td')[0].text()).slice(0, 3)).toEqual(['SOL', 'TEN', 'BTC'])

    const solChange = rows()[0].findAll('td')[2]
    expect(solChange.find('.change-num').text()).toBe('+70.21609263')
    expect(solChange.find('.change-num').classes()).toContain('positive')
    expect(solChange.attributes('title')).toBe('相对 2026-12-24')

    const tenChange = rows()[1].findAll('td')[2]
    expect(tenChange.find('.change-num').text()).toBe('-10')
    expect(tenChange.find('.change-num').classes()).toContain('negative')

    const btcChange = rows()[2].findAll('td')[2]
    expect(btcChange.find('.change-num').text()).toBe('0')
    expect(btcChange.find('.change-num').classes()).toContain('neutral')
  })

  it('report 无 accounts 时显示「数据源未提供分账号数据」占位', async () => {
    mockReady()
    const wrapper = await mountPage()
    const panel = wrapper.find('.accounts-panel')
    expect(panel.text()).toContain('数据源未提供分账号数据')
    expect(panel.findAll('.account-card')).toHaveLength(0)
  })

  it('分账号代币组成按小计降序；账号卡默认隐藏，点击展开 3 张并可收起', async () => {
    mockReady(makeReport((raw) => {
      raw.accounts = [
        {
          source: 'cex',
          venue: 'binance',
          account: 'spot-main',
          address: null,
          total_u: '303924.34',
          tokens: [
            { token: 'eth', quantity: '1', price_u: '303824.34', value_u: '303824.34' },
            { token: 'ada', quantity: '100', price_u: '1', value_u: '100.00' },
            { token: 'tiny', quantity: '1', price_u: '5', value_u: '5.00' },
          ],
        },
        {
          source: 'chain',
          venue: 'ethereum',
          account: 'wallet',
          address: '0x1234567890abcdef',
          total_u: '800000.00',
          tokens: [
            { token: 'btc', quantity: '0.01', price_u: '800000', value_u: '800000.00' },
          ],
        },
        {
          source: 'bank',
          venue: null,
          account: 'empty-account',
          address: null,
          total_u: '0.00',
          tokens: [],
        },
      ]
    }))
    const wrapper = await mountPage()
    const panel = wrapper.find('.accounts-panel')
    const accountsToggle = panel.find('.accounts-toggle')
    expect(accountsToggle.exists()).toBe(true)
    expect(accountsToggle.element.tagName).toBe('BUTTON')
    expect(accountsToggle.attributes('aria-expanded')).toBe('false')
    expect(accountsToggle.text()).toContain('账号明细（3 个）')
    expect(accountsToggle.text()).toContain('点击展开账号卡')
    expect(panel.findAll('.account-card')).toHaveLength(0)
    expect(panel.find('.accounts-grid').exists()).toBe(false)

    const charts = wrapper.findAllComponents({ name: 'EChartPanel' })
    const accountChart = charts.find((chart) => {
      const option = chart.props('option') as { series?: Array<{ type?: string }> }
      return option?.series?.[0]?.type === 'pie' && chart.element.closest('.accounts-composition')
    })
    expect(accountChart).toBeTruthy()
    const accountOption = accountChart!.props('option') as {
      series: Array<{ data: Array<{ name: string; value: number }> }>
      tooltip: { formatter: (params: unknown) => string }
    }
    expect(accountOption.series[0].data).toEqual([
      { name: 'chain / ethereum / wallet', value: 800000 },
      { name: 'cex / binance / spot-main', value: 303924.34 },
    ])
    const accountTooltip = accountOption.tooltip.formatter({ dataIndex: 0 })
    expect(accountTooltip).toContain('chain / ethereum / wallet')
    expect(accountTooltip).toContain('小计 U：800,000.00')
    expect(accountTooltip).toContain('占比：72.47%')

    const accountLegend = panel.findAll('.accounts-composition .legend-item')
    expect(accountLegend).toHaveLength(2)
    expect(accountLegend[0].text()).toContain('chain / ethereum / wallet')
    expect(accountLegend[0].text()).toContain('800,000.00')
    expect(accountLegend[0].text()).toContain('72.47%')
    expect(accountLegend[1].text()).toContain('27.53%')
    expect(panel.find('.accounts-composition .chart-center').text()).toContain('账号合计 (U)')
    expect(panel.find('.accounts-composition .chart-center').text()).toContain('1,103,924.34')

    expect(panel.find('.account-share-list').exists()).toBe(false)
    expect(panel.text()).not.toContain('全部账号占比明细')

    await accountsToggle.trigger('click')
    expect(accountsToggle.attributes('aria-expanded')).toBe('true')
    expect(accountsToggle.text()).toContain('点击收起账号卡')
    const cards = panel.findAll('.account-card')
    expect(cards).toHaveLength(3)
    expect(cards.map((card) => card.find('.account-name').text())).toEqual(['wallet', 'spot-main', 'empty-account'])
    expect(cards[1].text()).toContain('小计 U · 占比 27.53%')
    expect(cards[0].text()).toContain('chain')
    expect(cards[0].text()).toContain('ethereum')
    expect(cards[0].text()).toContain('0x1234567890abcdef')
    expect(cards[0].text()).toContain('800,000.00')

    const firstDetails = cards[0].find('details.account-details')
    expect(firstDetails.attributes('open')).toBeUndefined()
    expect(firstDetails.find('.table-wrap').exists()).toBe(false)
    expect(firstDetails.findAll('.legend-item')).toHaveLength(1)
    expect(firstDetails.find('.legend-item').text()).toContain('BTC')
    expect(firstDetails.find('.legend-item').text()).toContain('800,000.00')
    expect(firstDetails.find('.legend-item').text()).toContain('数量 0.01')
    expect(firstDetails.find('.legend-item').text()).toContain('100.00%')
    expect(firstDetails.find('.chart-center').exists()).toBe(false)
    const firstChart = firstDetails.findComponent({ name: 'EChartPanel' })
    expect(firstChart.exists()).toBe(true)
    const firstOption = firstChart.props('option') as { series: Array<{ type: string; data: Array<{ name: string; value: number }> }> }
    expect(firstOption.series[0].type).toBe('pie')
    expect(firstOption.series[0].data).toEqual([{ name: 'BTC', value: 800000 }])

    const secondDetails = cards[1].find('details.account-details')
    expect(secondDetails.text()).toContain('代币明细（3 项）')
    expect(secondDetails.find('.hidden-hint').text()).toBe('已隐藏 1 项 <10U')
    expect(secondDetails.find('.table-wrap').exists()).toBe(false)
    expect(secondDetails.findAll('.legend-item').map((item) => item.find('.legend-name').text())).toEqual([
      'ETH', 'ADA', '其他',
    ])
    expect(secondDetails.findAll('.legend-item').map((item) => item.find('.legend-value').text())).toEqual([
      '303,824.34', '100.00', '5.00',
    ])
    expect(secondDetails.text()).not.toContain('TINY')

    const emptyDetails = cards[2].find('details.account-details')
    expect(emptyDetails.text()).toContain('暂无代币明细')
    expect(emptyDetails.findAll('.legend-item')).toHaveLength(0)

    await accountsToggle.trigger('click')
    expect(accountsToggle.attributes('aria-expanded')).toBe('false')
    expect(accountsToggle.text()).toContain('点击展开账号卡')
    expect(panel.findAll('.account-card')).toHaveLength(0)
    expect(panel.find('.accounts-grid').exists()).toBe(false)
  })

  it('分账号区仅保留环图图例，「其他」可展开其余账号且无重复列表', async () => {
    mockReady(makeReport((raw) => {
      raw.accounts = Array.from({ length: 10 }, (_, index) => ({
        source: 'cex',
        venue: 'binance',
        account: `acct${index + 1}`,
        address: null,
        total_u: String((10 - index) * 10000),
        tokens: [{
          token: 'eth',
          quantity: '1',
          price_u: String((10 - index) * 10000),
          value_u: String((10 - index) * 10000),
        }],
      }))
    }))
    const wrapper = await mountPage()
    const panel = wrapper.find('.accounts-panel')
    expect(panel.text()).not.toContain('全部账号占比明细')
    expect(panel.find('.account-share-list').exists()).toBe(false)
    expect(panel.findAll('.account-card')).toHaveLength(0)
    const composition = panel.find('.accounts-composition')
    expect(composition.findAll('.legend-item')).toHaveLength(9)
    const otherLegend = composition.findAll('.legend-item').at(-1)!
    expect(otherLegend.text()).toContain('其他')
    const toggle = otherLegend.find('.other-toggle-btn')
    expect(toggle.exists()).toBe(true)
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(composition.find('.legend-other-list').exists()).toBe(false)

    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const extra = composition.findAll('.legend-other-list li')
    expect(extra).toHaveLength(2)
    expect(extra[0].text()).toContain('cex / binance / acct9')
    expect(extra[0].text()).toContain('20,000.00')
    expect(extra[1].text()).toContain('cex / binance / acct10')
    expect(extra[1].text()).toContain('10,000.00')

    await toggle.trigger('click')
    expect(composition.find('.legend-other-list').exists()).toBe(false)

    const accountsToggle = panel.find('.accounts-toggle')
    expect(accountsToggle.attributes('aria-expanded')).toBe('false')
    await accountsToggle.trigger('click')
    expect(accountsToggle.attributes('aria-expanded')).toBe('true')
    expect(panel.findAll('.account-card')).toHaveLength(10)
  })

  it('点击 btc 行展开变化明细：昨日与近 7 日（仅 3 日可用），再点收起', async () => {
    const report25 = makeReport()
    const report24 = makeReport((raw) => {
      raw.header.date = '2026-12-24'
      const btc = raw.totals.tokens.find((token) => token.token === 'btc')!
      btc.quantity = '6.0'
      btc.value_u = '300000.00'
    })
    const report23 = makeReport((raw) => {
      raw.header.date = '2026-12-23'
      const btc = raw.totals.tokens.find((token) => token.token === 'btc')!
      btc.quantity = '5.0'
      btc.value_u = '250000.00'
    })
    mockReports({ '2026-12-23': report23, '2026-12-24': report24, '2026-12-25': report25 })
    const wrapper = await mountPage()
    const btcRow = wrapper.findAll('.token-table .token-row').find((row) => row.text().includes('BTC'))!
    expect(btcRow.attributes('aria-expanded')).toBe('false')

    await btcRow.trigger('click')
    await flushPromises()
    await flushPromises()

    expect(btcRow.attributes('aria-expanded')).toBe('true')
    expect(repository.getReport).toHaveBeenCalledWith('2026-12-24')
    expect(repository.getReport).toHaveBeenCalledWith('2026-12-23')
    const detail = wrapper.find('.token-detail-panel')
    expect(detail.exists()).toBe(true)
    expect(detail.attributes('role')).toBe('dialog')
    expect(detail.attributes('aria-modal')).toBe('true')
    expect(detail.text()).toContain('昨日余额变化')
    expect(detail.text()).toContain('+0.45448512')
    expect(detail.text()).toContain('+7.57%')
    expect(detail.text()).toContain('价值变化 +18,967.75 U')
    expect(detail.text()).toContain('相对 2026-12-24')
    expect(detail.text()).toContain('近 7 日余额变化')
    expect(detail.text()).toContain('仅 3 日可用')
    expect(detail.text()).toContain('+1.45448512')
    expect(detail.text()).toContain('+29.09%')
    expect(detail.text()).toContain('相对 2026-12-23')
    const noAccounts = detail.find('.token-account-distribution')
    expect(noAccounts.text()).toContain('账号分布 / 各账号占比')
    expect(noAccounts.text()).toContain('持有账号 0 个')
    expect(noAccounts.text()).toContain('无账号分布数据')

    const historyChart = wrapper.findAllComponents({ name: 'EChartPanel' }).find((chart) => {
      const option = chart.props('option') as { series?: Array<{ type?: string }> }
      return option?.series?.[0]?.type === 'line'
    })
    expect(historyChart).toBeTruthy()
    const historyOption = historyChart!.props('option') as {
      series: Array<{ data: Array<number | null> }>
      xAxis: { data: string[] }
      tooltip: { formatter: (params: unknown) => string }
    }
    expect(historyOption.series[0].data).toEqual([5, 6, 6.45448512])
    expect(historyOption.xAxis.data).toEqual(['12-23', '12-24', '12-25'])
    expect(historyOption.tooltip.formatter({ dataIndex: 0 })).toContain('2026-12-23')

    await btcRow.trigger('click')
    expect(wrapper.find('.token-detail-panel').exists()).toBe(false)
    expect(btcRow.attributes('aria-expanded')).toBe('false')
  })

  it('弹窗展示该代币各账号占比与数量/价值，占比合计 100%', async () => {
    mockReady(makeReport((raw) => {
      const btc = raw.totals.tokens.find((item) => item.token === 'btc')!
      btc.quantity = '10'
      btc.price_u = '100'
      btc.value_u = '1000.00'
      raw.accounts = [
        {
          source: 'cex',
          venue: 'binance',
          account: 'main',
          address: null,
          total_u: '600.00',
          tokens: [{ token: 'btc', quantity: '6.0', price_u: '100', value_u: '600.00' }],
        },
        {
          source: 'chain',
          venue: 'ethereum',
          account: 'eth_wallet_main',
          address: '0xabc',
          total_u: '300.00',
          tokens: [{ token: 'btc', quantity: '3.0', price_u: '100', value_u: '300.00' }],
        },
        {
          source: 'chain',
          venue: 'unichain',
          account: 'unichain_wallet',
          address: '0xdef',
          total_u: '100.00',
          tokens: [{ token: 'btc', quantity: '1.0', price_u: '100', value_u: '100.00' }],
        },
        {
          source: 'bank',
          venue: 'bank_assets',
          account: 'zero',
          address: null,
          total_u: '0.00',
          tokens: [{ token: 'btc', quantity: '0', price_u: '100', value_u: '0.00' }],
        },
        {
          source: 'bank',
          venue: 'bank_assets',
          account: 'other',
          address: null,
          total_u: '50.00',
          tokens: [{ token: 'eth', quantity: '1', price_u: '50', value_u: '50.00' }],
        },
      ]
    }))
    const wrapper = await mountPage()
    const btcRow = wrapper.findAll('.token-table .token-row').find((row) => row.text().includes('BTC'))!
    await btcRow.trigger('click')
    await flushPromises()
    await flushPromises()

    const section = wrapper.find('.token-account-distribution')
    expect(section.exists()).toBe(true)
    expect(section.text()).toContain('账号分布 / 各账号占比')
    expect(section.text()).toContain('持有账号 4 个')
    const items = section.findAll('.token-account-list li')
    expect(items).toHaveLength(4)
    expect(items[0].text()).toContain('cex / binance / main')
    expect(items[0].find('.token-account-qty').text()).toBe('数量 6')
    expect(items[0].text()).toContain('600.00 U')
    expect(items[0].text()).toContain('60.00%')
    expect(items[1].text()).toContain('chain / ethereum / eth_wallet_main')
    expect(items[1].text()).toContain('300.00 U')
    expect(items[1].text()).toContain('30.00%')
    expect(items[2].text()).toContain('chain / unichain / unichain_wallet')
    expect(items[2].text()).toContain('100.00 U')
    expect(items[2].text()).toContain('10.00%')
    expect(items[3].text()).toContain('bank / bank_assets / zero')
    expect(items[3].text()).toContain('0.00 U')
    expect(items[3].text()).toContain('0.00%')
    expect(section.text()).not.toContain('bank / bank_assets / other')
    expect(section.find('.chart-center').text()).toContain('代币合计 (U)')
    expect(section.find('.chart-center').text()).toContain('1,000.00')
    expect(section.findAll('.legend-item')).toHaveLength(3)

    const accountChart = wrapper.findAllComponents({ name: 'EChartPanel' }).find((chart) =>
      Boolean(chart.element.closest('.token-account-distribution')),
    )
    expect(accountChart).toBeTruthy()
    const option = accountChart!.props('option') as {
      series: Array<{ type: string; data: Array<{ name: string; value: number }> }>
      tooltip: { formatter: (params: unknown) => string }
    }
    expect(option.series[0].type).toBe('pie')
    expect(option.series[0].data).toEqual([
      { name: 'cex / binance / main', value: 600 },
      { name: 'chain / ethereum / eth_wallet_main', value: 300 },
      { name: 'chain / unichain / unichain_wallet', value: 100 },
    ])
    const tooltip = option.tooltip.formatter({ dataIndex: 0 })
    expect(tooltip).toContain('cex / binance / main')
    expect(tooltip).toContain('价值 U：600.00')
    expect(tooltip).toContain('占比：60.00%')
  })

  it('代币变化弹窗支持关闭按钮 / Esc / 遮罩关闭', async () => {
    mockReady()
    const wrapper = await mountPage()
    const btcRow = wrapper.findAll('.token-table .token-row').find((row) => row.text().includes('BTC'))!

    await btcRow.trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    await wrapper.find('.modal-close').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)

    await btcRow.trigger('click')
    await flushPromises()
    await flushPromises()
    await wrapper.find('[role="dialog"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)

    await btcRow.trigger('click')
    await flushPromises()
    await flushPromises()
    await wrapper.find('.token-modal-backdrop').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('代币行支持键盘 Enter/Space 展开与收起（aria-expanded）', async () => {
    mockReady()
    const wrapper = await mountPage()
    const btcRow = wrapper.findAll('.token-table .token-row').find((row) => row.text().includes('BTC'))!
    expect(btcRow.attributes('tabindex')).toBe('0')
    expect(btcRow.attributes('aria-expanded')).toBe('false')

    await btcRow.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    await flushPromises()
    expect(btcRow.attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('.token-detail-panel').exists()).toBe(true)

    await btcRow.trigger('keydown', { key: ' ' })
    expect(btcRow.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.token-detail-panel').exists()).toBe(false)
  })

  it('历史日期 404 跳过不报错，并标注实际可用天数', async () => {
    const report25 = makeReport()
    const report24 = makeReport((raw) => {
      raw.header.date = '2026-12-24'
      const btc = raw.totals.tokens.find((token) => token.token === 'btc')!
      btc.quantity = '6.0'
      btc.value_u = '300000.00'
    })
    mockReports({ '2026-12-24': report24, '2026-12-25': report25 })
    const wrapper = await mountPage()
    const btcRow = wrapper.findAll('.token-table .token-row').find((row) => row.text().includes('BTC'))!
    await btcRow.trigger('click')
    await flushPromises()
    await flushPromises()

    expect(repository.getReport).toHaveBeenCalledWith('2026-12-22')
    const detail = wrapper.find('.token-detail-panel')
    expect(detail.text()).toContain('仅 2 日可用')
    expect(detail.text()).toContain('相对 2026-12-24')
    expect(detail.text()).not.toContain('2026-12-22')
    expect(detail.text()).toContain('+7.57%')
  })

  it('无历史可用日时显示「暂无历史对比」', async () => {
    mockReports({ '2026-12-25': makeReport() })
    const wrapper = await mountPage()
    const btcRow = wrapper.findAll('.token-table .token-row').find((row) => row.text().includes('BTC'))!
    await btcRow.trigger('click')
    await flushPromises()
    await flushPromises()
    const detail = wrapper.find('.token-detail-panel')
    expect(detail.text()).toContain('仅 1 日可用')
    expect(detail.text()).toContain('暂无历史对比')
    expect(detail.find('.token-modal-chart').text()).toContain('暂无历史对比')
    const changeCell = wrapper.find('.token-table .token-row .change-cell')
    expect(changeCell.text()).toBe('—')
    expect(changeCell.attributes('title')).toBe('暂无历史对比')
  })

  it('负债先总后明细：拆分 281,270.41 / 71,461.41 与占比，明细默认折叠可展开 23 项', async () => {
    mockReady()
    const wrapper = await mountPage()
    const panel = wrapper.find('.liabilities-panel')
    const breakdown = panel.find('.liability-breakdown')
    const items = breakdown.findAll('.breakdown-item')
    expect(items[0].text()).toContain('配置 / 债务负债')
    expect(items[0].text()).toContain('20 项')
    expect(items[0].text()).toContain('281,270.41')
    expect(items[0].text()).toContain('79.74%')
    expect(items[1].text()).toContain('负余额负债')
    expect(items[1].text()).toContain('3 项')
    expect(items[1].text()).toContain('71,461.41')
    expect(items[1].text()).toContain('20.26%')

    const details = panel.find('details.liability-details')
    expect(details.exists()).toBe(true)
    expect(details.attributes('open')).toBeUndefined()
    expect(details.find('summary').text()).toContain('负债明细（23 项）')
    expect(details.find('.summary-hint').text()).toBe('点击展开 / 收起负债明细')
    expect(details.findAll('.liabilities-table tbody tr')).toHaveLength(23)
    // W60 后负债明细不再展示类型/备注列，类型区分仍由上方构成区承担
    expect(details.find('.liabilities-table thead').text()).not.toContain('类型')
    expect(details.find('.liabilities-table thead').text()).not.toContain('备注')
    expect(details.findAll('.liabilities-table thead th')).toHaveLength(5)
    expect(details.find('.liabilities-table').text()).toContain('CJH')
    expect(details.find('.liabilities-table thead').text()).toContain('数量')
    expect(details.find('[data-metric="liabilities-table-total"]').text()).toBe('352,731.82')
    const collapseBtn = details.find('.details-foot .details-collapse-btn')
    expect(collapseBtn.text()).toBe('收起负债明细 ↑')
    await collapseBtn.trigger('click')
    expect((details.element as HTMLDetailsElement).open).toBe(false)
  })

  it('未定价代币与其他余额标注不计入总资产，自服务 ok=false 展示降级消息', async () => {
    mockReady(makeReport((raw) => {
      raw.self_service_balance.ok = false
      raw.self_service_balance.message = 'upstream timeout'
      raw.self_service_balance.error_kind = 'timeout'
    }))
    const wrapper = await mountPage()
    const unpriced = wrapper.find('.unpriced-panel')
    expect(unpriced.text()).toContain('不计入总资产')
    expect(unpriced.text()).toContain('7wbsaevqow9hlsazpvcdnsqssd9urgmhh2eortaac3t1')
    expect(unpriced.text()).toContain('数量 1')

    const selfService = wrapper.find('.self-service-panel')
    expect(selfService.text()).toContain('不计入总资产')
    expect(selfService.text()).toContain('ctp')
    expect(selfService.text()).toContain('ctp-cqf')
    expect(selfService.text()).toContain('71505.345')
    expect(selfService.text()).toContain('余额读取降级')
    expect(selfService.text()).toContain('upstream timeout')
  })

  it('Polymarket 余额独立区块展示 pm_main，0 显示 0、null 显示占位，且不计入总资产/负债', async () => {
    mockReady()
    const wrapper = await mountPage()
    const pm = wrapper.find('.pm-main-panel')
    expect(pm.exists()).toBe(true)
    expect(pm.attributes('aria-label')).toBe('Polymarket 余额')
    expect(pm.text()).toContain('不计入总资产 / 负债')
    expect(pm.text()).toContain('polymarket')
    expect(pm.text()).toContain('pm_main')
    expect(pm.text()).toContain('spot')
    expect(pm.text()).toContain('2026-12-25T16:54:30+08:00')
    const cells = pm.findAll('.compact-table tbody tr')[0].findAll('td').map((cell) => cell.text())
    expect(cells).toEqual(['USDC', '0', '0', '—', '—'])
    expect(wrapper.find('.hero').find('[data-metric="total-assets"]').text()).toBe('1,103,924.34')
    expect(wrapper.find('.hero').find('[data-metric="total-liabilities"]').text()).toBe('352,731.82')
    expect(wrapper.find('.hero').find('[data-metric="net-assets"]').text()).toBe('751,192.52')
    const html = wrapper.html()
    expect(html.indexOf('其他余额')).toBeLessThan(html.indexOf('Polymarket 余额'))
    expect(html.indexOf('Polymarket 余额')).toBeLessThan(html.indexOf('报告信息与配置'))
  })

  it('pm_main ok=false 展示 message/reason 降级；余额不计入合计与图', async () => {
    mockReady(makeReport((raw) => {
      raw.pm_main_balance.ok = false
      raw.pm_main_balance.message = 'polymarket upstream timeout'
      raw.pm_main_balance.reason = 'upstream_timeout'
      raw.pm_main_balance.http_status = 504
      raw.pm_main_balance.balances = [{
        currency: 'USDC',
        equity: '999999',
        available: '999999',
        margin_used: null,
        unrealized_pnl: null,
        update_ms: null,
      }]
    }))
    const wrapper = await mountPage()
    const pm = wrapper.find('.pm-main-panel')
    expect(pm.find('.alert-danger').text()).toContain('余额读取降级')
    expect(pm.find('.alert-danger').text()).toContain('polymarket upstream timeout')
    expect(pm.find('.alert-danger').text()).toContain('upstream_timeout')
    expect(pm.find('.compact-table tbody').text()).toContain('999999')
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('1,103,924.34')
    expect(wrapper.find('[data-metric="token-total"]').text()).toBe('1,103,924.34')
    const option = wrapper.findComponent({ name: 'EChartPanel' }).props('option') as {
      series: Array<{ data: Array<{ value: number }> }>
    }
    expect(option.series[0].data.reduce((sum, item) => sum + item.value, 0)).toBeCloseTo(1103924.34, 2)
    expect(wrapper.find('.accounts-panel').text()).toContain('数据源未提供分账号数据')
  })

  it('旧报告缺少 pm_main_balance 字段显示占位不报错', async () => {
    mockReady(makeReport((raw) => {
      (raw as { pm_main_balance?: unknown }).pm_main_balance = undefined
    }))
    const wrapper = await mountPage()
    expect(wrapper.find('.pm-main-panel').text()).toContain('暂无 pm_main 数据')
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('1,103,924.34')
  })

  it('切换日期重新读取对应报告并重置排序与 sha 展开状态', async () => {
    const report25 = makeReport()
    const report24 = makeReport((raw) => {
      raw.header.date = '2026-12-24'
      raw.header.data_timepoint = '2230'
      raw.header.run_id = '2026-12-24T2230-29cecd'
      raw.totals.total_assets_u = '1039658.28'
      raw.totals.total_liabilities_u = '282561.41'
      raw.totals.net_assets_u = '757096.87'
      raw.totals.tokens = [
        { token: 'btc', quantity: '1', price_u: '100', value_u: '100.00' },
      ]
      raw.liabilities = { items: [], total_u: '282561.41', pending: false }
    })
    mockReports({ '2026-12-24': report24, '2026-12-25': report25 })
    const wrapper = await mountPage()
    await wrapper.find('.sort-btn').trigger('click')
    await wrapper.find('.link-btn').trigger('click')

    emitDate('20261224')
    await flushPromises()
    await flushPromises()

    expect(repository.getReport).toHaveBeenCalledWith('2026-12-24')
    expect(testRouter?.currentRoute.value.query.date).toBe('2026-12-24')
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('1,039,658.28')
    expect(wrapper.find('[data-metric="net-assets"]').text()).toBe('757,096.87')
    expect(wrapper.find('.top-toolbar').text()).toContain('2230')
    expect(wrapper.find('.sort-btn').text()).toContain('↓')
    expect(wrapper.find('.report-details').text()).not.toContain(
      '7f5fda3d3f778c327bc7ad7dccb6d67f47aac0889a799a703c2b37795d5dbf9e',
    )
  })

  it('URL 直达：YYYYMMDD 与 YYYY-MM-DD 解析一致并回写稳定格式', async () => {
    mockReady()
    await mountPage('/zkfin2027?date=20261225')
    expect(repository.getReport).toHaveBeenCalledWith('2026-12-25')
    expect(testRouter?.currentRoute.value.query.date).toBe('2026-12-25')
  })

  it('无 URL 日期时默认加载北京时间今天并写入 URL', async () => {
    mockReady()
    const wrapper = await mountPage('/zkfin2027')
    expect(repository.getReport).toHaveBeenCalledWith('2026-12-25')
    expect(testRouter?.currentRoute.value.query.date).toBe('2026-12-25')
    expect(wrapper.find('.date-stepper-stub').text()).toBe('20261225')
  })

  it('W65：无 URL 日期默认取探测到的最新有数据日，可用日白名单传给日期控件', async () => {
    repository.probeAvailableDates.mockResolvedValue(['2026-12-22', '2026-12-23'])
    mockReady()
    const wrapper = await mountPage('/zkfin2027')
    expect(repository.getReport).toHaveBeenCalledWith('2026-12-23')
    expect(testRouter?.currentRoute.value.query.date).toBe('2026-12-23')
    expect(wrapper.findComponent({ name: 'DateStepper' }).props('enabledDates'))
      .toEqual(['20261222', '20261223'])
  })

  it('W65：当前日目录被删后自动刷新回落最新可用日，用户手选日保持空态', async () => {
    repository.probeAvailableDates.mockResolvedValue(['2026-12-25'])
    mockReady()
    const wrapper = await mountPage('/zkfin2027')
    expect(wrapper.find('.date-stepper-stub').text()).toBe('20261225')

    // 模拟删除 2026-12-25 目录：探测与读取都只剩 24 日
    repository.probeAvailableDates.mockResolvedValue(['2026-12-24'])
    mockReports({ '2026-12-24': makeReport((raw) => { raw.header.date = '2026-12-24' }) })
    const visibilitySpy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    try {
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      await flushPromises()
    } finally {
      visibilitySpy.mockRestore()
    }
    expect(wrapper.find('.date-stepper-stub').text()).toBe('20261224')
    expect(testRouter?.currentRoute.value.query.date).toBe('2026-12-24')
    expect(wrapper.find('[data-metric="total-assets"]').exists()).toBe(true)

    // 手选一个探测外的日期：保持「该日暂无数据」，不被自动回落改写
    emitDate('20261220')
    await flushPromises()
    expect(wrapper.text()).toContain('该日暂无 zkfin2027 数据')
    const visibilitySpy2 = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    try {
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      await flushPromises()
    } finally {
      visibilitySpy2.mockRestore()
    }
    expect(wrapper.find('.date-stepper-stub').text()).toBe('20261220')
    expect(wrapper.text()).toContain('该日暂无 zkfin2027 数据')
  })

  it('所选日期 404：显示无数据页，不回退旧日期且页头保留当前日期', async () => {
    repository.getReport.mockResolvedValue({ value: null, status: 'missing' })
    const wrapper = await mountPage('/zkfin2027?date=2026-12-21')
    expect(wrapper.text()).toContain('该日暂无 zkfin2027 数据')
    expect(wrapper.find('.hero').exists()).toBe(false)
    expect(wrapper.find('.top-toolbar').text()).toContain('2026-12-21')
    const requested = repository.getReport.mock.calls.map((call) => String(call[0]))
    expect(requested.every((date) => date === '2026-12-21')).toBe(true)
  })

  it('手动刷新清缓存并原地更新为新报告数据', async () => {
    mockReady()
    const wrapper = await mountPage()
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('1,103,924.34')
    const updated = makeReport((raw) => {
      raw.header.run_id = '2026-12-25T0941-new999'
      raw.totals.total_assets_u = '950000.00'
      raw.totals.net_assets_u = '800000.00'
    })
    repository.getReport.mockResolvedValue({ value: updated, status: 'ok' })

    await wrapper.find('.refresh-data-btn').trigger('click')
    await flushPromises()
    await flushPromises()

    expect(repository.clearCache).toHaveBeenCalled()
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('950,000.00')
    expect(wrapper.find('[data-metric="net-assets"]').text()).toBe('800,000.00')
    expect(wrapper.find('.top-toolbar').text()).toContain('刷新')
  })

  it('页面重新可见时自动检查更新并清缓存', async () => {
    mockReady()
    const wrapper = await mountPage()
    const visibilitySpy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    try {
      const updated = makeReport((raw) => {
        raw.totals.total_assets_u = '960000.00'
      })
      repository.getReport.mockResolvedValue({ value: updated, status: 'ok' })
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      await flushPromises()
      expect(repository.clearCache).toHaveBeenCalled()
      expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('960,000.00')
    } finally {
      visibilitySpy.mockRestore()
    }
  })

  it('报告读取错误显示重试，不抛错', async () => {
    repository.getReport.mockResolvedValueOnce({ value: null, status: 'error' })
    const wrapper = await mountPage()
    expect(wrapper.find('[role="alert"]').text()).toContain('报告读取失败')

    repository.getReport.mockResolvedValue({ value: makeReport(), status: 'ok' })
    await wrapper.find('.action-btn').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('1,103,924.34')
  })

  it('数据文本一律转义渲染，不产生注入节点', async () => {
    const malicious = '<img src=x onerror="window.__xss=1">'
    mockReady(makeReport((raw) => {
      raw.header.data_timepoint = malicious
      raw.totals.tokens = [
        { token: malicious, quantity: '1', price_u: '1', value_u: '999999.00' },
        ...raw.totals.tokens.slice(1),
      ]
      raw.liabilities.items[0].name = '<script>window.__xss=2</script>'
      raw.liabilities.items[0].note = malicious
      raw.self_service_balance.account = malicious
      raw.accounts = [
        {
          source: malicious,
          venue: malicious,
          account: malicious,
          address: malicious,
          total_u: '100.00',
          tokens: [{ token: malicious, quantity: '1', price_u: '1', value_u: '100.00' }],
        },
      ]
    }))
    const wrapper = await mountPage()
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('script').exists()).toBe(false)
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined()
    expect(wrapper.find('.token-table').text()).toContain(malicious)
    expect(wrapper.find('.accounts-panel').text()).toContain(malicious)
    expect(wrapper.html()).toContain('&lt;img src=x')
    expect(wrapper.find('.accounts-panel').html()).toContain('&lt;img src=x')

    const option = wrapper.findComponent({ name: 'EChartPanel' }).props('option') as {
      tooltip: { formatter: (params: unknown) => string }
    }
    const tooltip = option.tooltip.formatter({ dataIndex: 0 })
    expect(tooltip).toContain('&lt;img src=x')
    expect(tooltip).not.toContain('<img src=x')
  })

  it('字段缺失/空数组时不崩溃，显示占位', async () => {
    mockReady(emptyReport())
    const wrapper = await mountPage()
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('—')
    expect(wrapper.find('[data-metric="liabilities-total"]').text()).toBe('—')
    expect(wrapper.find('[data-metric="token-total"]').text()).toBe('—')
    expect(wrapper.find('details.token-details summary').text()).toContain('分代币明细（0 项）')
    expect(wrapper.text()).toContain('暂无可视化数据')
    expect(wrapper.text()).toContain('暂无代币明细')
    expect(wrapper.find('.token-details .hidden-hint').exists()).toBe(false)
    expect(wrapper.find('.accounts-panel').text()).toContain('数据源未提供分账号数据')
    expect(wrapper.text()).toContain('暂无负债明细')
    expect(wrapper.find('.unpriced-panel').exists()).toBe(false)
    expect(wrapper.text()).toContain('暂无其他余额数据')
    expect(wrapper.find('.pm-main-panel').text()).toContain('暂无 pm_main 数据')
    expect(wrapper.find('.report-details').exists()).toBe(true)
  })
})
