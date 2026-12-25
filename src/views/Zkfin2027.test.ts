import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import Zkfin2027 from './Zkfin2027.vue'
import type { Zkfin2027Report } from '@/models/zkfin2027'

const repository = vi.hoisted(() => ({
  getIndex: vi.fn(),
  getReport: vi.fn(),
}))

vi.mock('@/data/repository/zkfin2027Repository', () => ({
  zkfin2027Repository: repository,
}))

const wrappers: VueWrapper[] = []

function makeTokens(count = 34) {
  return Array.from({ length: count }, (_, index) => ({
    token: index === 0 ? 'ada' : `tok${String(index).padStart(2, '0')}`,
    quantity: index === 0 ? '0.00910000' : String(index * 10),
    priceU: index === 0 ? '0.130552' : '1',
    valueU: index < 2 ? '0.00' : String(index * 100),
  }))
}

function makeReport(overrides: Partial<Zkfin2027Report> = {}): Zkfin2027Report {
  return {
    header: {
      date: '2026-12-25',
      dataTimepoint: '0941',
      runId: '2026-12-25T0941-demo',
      ruleVersion: 'v1',
      configEffectiveDates: { bank_assets: '2026-12-25', rules: '2026-12-23' },
      configSha256: { bank_assets: '7f5fda3d3f778c327bc7ad7d', rules: '22694a55f752219ecbd7f055' },
      rawManifestSummary: '3 个文件, sha256=demo',
      generatedAt: '2026-12-25T09:42:30+08:00',
    },
    totals: {
      totalAssetsU: '1032462.93',
      totalLiabilitiesU: '281270.41',
      netAssetsU: '751192.52',
      liabilitiesPending: false,
      tokens: makeTokens(),
      unpriced: [{ token: 'unknown-token', quantity: '1' }],
    },
    liabilities: {
      items: [
        {
          name: 'CJH',
          kind: 'config',
          currency: 'usdt',
          amount: '15075.637',
          priceU: '0.999556',
          valueU: '15068.94',
          note: 'portfolio=CJH | column=ai_crypto_usdt',
        },
      ],
      totalU: '281270.41',
      pending: false,
    },
    selfServiceBalance: {
      exchange: 'ctp',
      account: 'ctp-demo',
      instrumentType: 'futures',
      source: 'trading-service/balance',
      endpoint: '/api/v1/exchange/balance',
      collectedAt: '2026-12-25T09:42:19+08:00',
      ok: true,
      httpStatus: '200',
      code: '0',
      message: 'success',
      reason: null,
      errorKind: null,
      serverTimeMs: '1700000000000',
      balances: [
        {
          currency: 'CNY',
          equity: '71505.345',
          available: '64030.14',
          marginUsed: '3622.5',
          unrealizedPnl: '0',
          updateMs: null,
        },
      ],
    },
    ...overrides,
  }
}

function emptyReport(): Zkfin2027Report {
  return {
    header: {
      date: null,
      dataTimepoint: null,
      runId: null,
      ruleVersion: null,
      configEffectiveDates: {},
      configSha256: {},
      rawManifestSummary: null,
      generatedAt: null,
    },
    totals: {
      totalAssetsU: null,
      totalLiabilitiesU: null,
      netAssetsU: null,
      liabilitiesPending: false,
      tokens: [],
      unpriced: [],
    },
    liabilities: { items: [], totalU: null, pending: false },
    selfServiceBalance: null,
  }
}

async function mountPage() {
  const wrapper = mount(Zkfin2027)
  wrappers.push(wrapper)
  await flushPromises()
  await flushPromises()
  return wrapper
}

function firstTokenRow(wrapper: VueWrapper): string[] {
  const cells = wrapper.findAll('.token-panel tbody tr')[0].findAll('td')
  return cells.map((cell) => cell.text())
}

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.clearAllMocks()
})

describe('Zkfin2027 页面', () => {
  it('默认加载 index.latest，展示页头、汇总、34 代币、自服务余额与负债合计', async () => {
    repository.getIndex.mockResolvedValue({
      value: { dates: ['2026-12-24', '2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    repository.getReport.mockResolvedValue({ value: makeReport(), status: 'ok' })

    const wrapper = await mountPage()

    expect(repository.getReport).toHaveBeenCalledWith('2026-12-25')
    const select = wrapper.find<HTMLSelectElement>('#zkfin2027-date')
    expect(select.element.value).toBe('2026-12-25')
    expect(select.findAll('option').map((option) => option.text())).toEqual(['2026-12-25', '2026-12-24'])
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('1032462.93')
    expect(wrapper.find('[data-metric="total-liabilities"]').text()).toBe('281270.41')
    expect(wrapper.find('[data-metric="net-assets"]').text()).toBe('751192.52')
    expect(wrapper.find('.token-panel').text()).toContain('共 34 个代币')
    expect(wrapper.findAll('.token-panel tbody tr')).toHaveLength(34)
    expect(wrapper.text()).toContain('2026-12-25T0941-demo')
    expect(wrapper.text()).toContain('v1')
    expect(wrapper.text()).toContain('3 个文件, sha256=demo')
    expect(wrapper.text()).toContain('7f5fda3d3f77')
    expect(wrapper.text()).toContain('不计入总资产')
    expect(wrapper.find('.self-service-panel').text()).toContain('71505.345')
    expect(wrapper.find('[data-metric="liabilities-total"]').text()).toBe('281270.41')
    expect(wrapper.find('.liabilities-table').text()).toContain('CJH')
  })

  it('切换日期会读取对应 report.json 并重置排序', async () => {
    repository.getIndex.mockResolvedValue({
      value: { dates: ['2026-12-24', '2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    repository.getReport
      .mockResolvedValueOnce({ value: makeReport(), status: 'ok' })
      .mockResolvedValueOnce({
        value: makeReport({
          header: { ...makeReport().header, date: '2026-12-24', runId: '2026-12-24T0900-demo' },
          totals: { ...makeReport().totals, totalAssetsU: '999999.99' },
        }),
        status: 'ok',
      })

    const wrapper = await mountPage()
    await wrapper.find('.sort-btn').trigger('click')
    expect(firstTokenRow(wrapper)[0]).toBe('tok33')

    await wrapper.find('#zkfin2027-date').setValue('2026-12-24')
    await flushPromises()

    expect(repository.getReport).toHaveBeenLastCalledWith('2026-12-24')
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('999999.99')
    expect(wrapper.text()).toContain('2026-12-24T0900-demo')
    expect(firstTokenRow(wrapper)[0]).toBe('ada')
  })

  it('按价值排序支持降序/升序/恢复，0 值代币始终保留', async () => {
    repository.getIndex.mockResolvedValue({
      value: { dates: ['2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    repository.getReport.mockResolvedValue({ value: makeReport(), status: 'ok' })

    const wrapper = await mountPage()
    const sortButton = wrapper.find('.sort-btn')
    expect(firstTokenRow(wrapper)[3]).toBe('0.00')
    expect(wrapper.findAll('.token-panel tbody tr')).toHaveLength(34)

    await sortButton.trigger('click')
    expect(firstTokenRow(wrapper)).toEqual(['tok33', '330', '1', '3300'])
    expect(wrapper.findAll('.token-panel tbody tr')).toHaveLength(34)

    await sortButton.trigger('click')
    expect(firstTokenRow(wrapper)).toEqual(['ada', '0.00910000', '0.130552', '0.00'])
    expect(wrapper.find('th[aria-sort="ascending"]').exists()).toBe(true)
    expect(wrapper.findAll('.token-panel tbody tr')).toHaveLength(34)

    await sortButton.trigger('click')
    expect(firstTokenRow(wrapper)[0]).toBe('ada')
    expect(wrapper.find('th[aria-sort="none"]').exists()).toBe(true)
  })

  it('index 缺失 404 时显示空态，不请求报告', async () => {
    repository.getIndex.mockResolvedValue({ value: null, status: 'missing' })

    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('暂无 zkfin2027 数据')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(repository.getReport).not.toHaveBeenCalled()
  })

  it('报告缺失 404 时显示该日空态', async () => {
    repository.getIndex.mockResolvedValue({
      value: { dates: ['2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    repository.getReport.mockResolvedValue({ value: null, status: 'missing' })

    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('该日暂无报告')
    expect(wrapper.find('[data-metric="total-assets"]').exists()).toBe(false)
  })

  it('索引/报告读取异常显示错误并可重试', async () => {
    repository.getIndex.mockResolvedValueOnce({ value: null, status: 'error' })
    const wrapper = await mountPage()
    expect(wrapper.find('[role="alert"]').text()).toContain('日期索引读取失败')

    repository.getIndex.mockResolvedValueOnce({
      value: { dates: ['2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    repository.getReport.mockResolvedValueOnce({ value: null, status: 'error' })
    await wrapper.find('.action-btn').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toContain('报告读取失败')

    repository.getReport.mockResolvedValueOnce({ value: makeReport(), status: 'ok' })
    await wrapper.find('.action-btn').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('1032462.93')
  })

  it('pending 与自服务余额降级时显示明确提示', async () => {
    const report = makeReport({
      totals: { ...makeReport().totals, liabilitiesPending: true },
      liabilities: { ...makeReport().liabilities, pending: true },
      selfServiceBalance: {
        ...makeReport().selfServiceBalance!,
        ok: false,
        message: 'upstream timeout',
        errorKind: 'timeout',
        balances: [],
      },
    })
    repository.getIndex.mockResolvedValue({
      value: { dates: ['2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    repository.getReport.mockResolvedValue({ value: report, status: 'ok' })

    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('liabilities_pending = true')
    expect(wrapper.text()).toContain('liabilities.pending = true')
    expect(wrapper.text()).toContain('余额读取降级')
    expect(wrapper.text()).toContain('upstream timeout')
    expect(wrapper.text()).toContain('暂无余额明细')
  })

  it('数据文本一律转义渲染，不产生注入节点', async () => {
    const report = makeReport({
      totals: {
        ...makeReport().totals,
        tokens: [
          {
            token: '<img src=x onerror="window.__xss=1">',
            quantity: '1',
            priceU: '1',
            valueU: '1',
          },
        ],
      },
      liabilities: {
        items: [
          {
            name: '<script>window.__xss=2</script>',
            kind: 'k',
            currency: 'usdt',
            amount: '1',
            priceU: '1',
            valueU: '1',
            note: '<img src=y onerror="window.__xss=3">',
          },
        ],
        totalU: '1',
        pending: false,
      },
      selfServiceBalance: {
        ...makeReport().selfServiceBalance!,
        account: '<img src=z onerror="window.__xss=4">',
      },
    })
    repository.getIndex.mockResolvedValue({
      value: { dates: ['2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    repository.getReport.mockResolvedValue({ value: report, status: 'ok' })

    const wrapper = await mountPage()

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('script').exists()).toBe(false)
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined()
    expect(wrapper.text()).toContain('<img src=x onerror="window.__xss=1">')
    expect(wrapper.html()).toContain('&lt;img src=x')
  })

  it('报告字段缺失或为空时不崩溃，显示占位', async () => {
    repository.getIndex.mockResolvedValue({
      value: { dates: ['2026-12-25'], latest: '2026-12-25' },
      status: 'ok',
    })
    repository.getReport.mockResolvedValue({ value: emptyReport(), status: 'ok' })

    const wrapper = await mountPage()

    expect(wrapper.find('[data-metric="total-assets"]').text()).toBe('—')
    expect(wrapper.find('[data-metric="net-assets"]').text()).toBe('—')
    expect(wrapper.find('[data-metric="liabilities-total"]').text()).toBe('—')
    expect(wrapper.text()).toContain('暂无代币明细')
    expect(wrapper.text()).toContain('暂无自服务余额数据')
    expect(wrapper.text()).toContain('暂无负债明细')
  })
})
