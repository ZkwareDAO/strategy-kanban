import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ZkfinDashboard from './ZkfinDashboard.vue'
import { datasourceConfig } from '@/data/config'

const fake = vi.hoisted(() => {
  type TextResult = { text: string | null; status: 'ok' | 'missing' | 'error' }
  const files = new Map<string, string>()
  const deferred = new Set<string>()
  const resolvers = new Map<string, Array<(result: TextResult) => void>>()
  const signals: Array<{ url: string; signal?: AbortSignal }> = []
  let onRequest: ((key: string) => void) | null = null
  const keyOf = (url: string) => url.split('?')[0]
  const http = {
    fetchText: async () => null,
    fetchTextWithStatus: (url: string, signal?: AbortSignal): Promise<TextResult> => {
      const key = keyOf(url)
      signals.push({ url: key, signal })
      if (deferred.has(key)) {
        onRequest?.(key)
        return new Promise<TextResult>((resolve, reject) => {
          const list = resolvers.get(key) ?? []
          list.push(resolve)
          resolvers.set(key, list)
          const fail = () => {
            const error = new Error('Aborted')
            error.name = 'AbortError'
            reject(error)
          }
          if (signal?.aborted) fail()
          else signal?.addEventListener('abort', fail, { once: true })
        })
      }
      const text = files.get(key)
      if (text === undefined) return Promise.resolve({ text: null, status: 'missing' })
      return Promise.resolve({ text, status: 'ok' })
    },
    fetchJson: async () => null,
    fetchJsonWithStatus: async () => ({ value: null, status: 'missing' }),
    fetchCsv: async () => [],
    fetchCsvWithStatus: async () => ({ rows: [], status: 'missing' }),
    clearCache: () => {},
  }
  return {
    files,
    deferred,
    resolvers,
    signals,
    http,
    keyOf,
    setOnRequest: (handler: ((key: string) => void) | null) => { onRequest = handler },
    resolve: (key: string, text: string) => {
      const list = resolvers.get(key) ?? []
      resolvers.delete(key)
      for (const resolve of list) resolve({ text, status: 'ok' })
    },
  }
})

vi.mock('@/data/http', () => ({ http: fake.http }))
vi.mock('@/services/autoRefresh', () => ({
  useAutoRefresh: vi.fn(() => ({ resetBaseline: vi.fn() })),
}))

const AssetOverviewStub = {
  name: 'AssetOverview',
  props: [
    'rows', 'current', 'summary', 'currentDate', 'summaryError', 'assetError',
    'seriesError', 'ytdError', 'ytdBase', 'seriesLoading', 'range', 'legacy',
  ],
  emits: ['retry', 'update:range'],
  template: '<div class="asset-overview-stub" />',
}

const assetMd = (date: string, total: string, debt: string, net: string) => [
  '| Date | total | total_debts | net_assets |',
  '| --- | --- | --- | --- |',
  `| ${date} | ${total} | ${debt} | ${net} |`,
].join('\n')

const ASSET_A_URL = '/zkfin-data/portfolios/202612/20261217/daily-asset-report.md'
const ASSET_B_URL = '/zkfin-data/portfolios/202612/20261216/daily-asset-report.md'

describe('ZkfinDashboard legacy 真实仓库并发切换', () => {
  let wrapper: VueWrapper | null = null
  let bRequestedResolve = () => {}
  const originalSource = datasourceConfig.data.zkfinSource

  beforeEach(() => {
    datasourceConfig.data.zkfinSource = 'legacy-markdown'
    datasourceConfig.features.zkfin = true
    bRequestedResolve = () => {}
    fake.files.clear()
    fake.deferred.clear()
    fake.resolvers.clear()
    fake.signals.length = 0
    fake.setOnRequest(null)
    fake.files.set(ASSET_A_URL, assetMd('2026-12-17', '1,200', '400', '800'))
    fake.deferred.add(ASSET_B_URL)
    fake.setOnRequest((key) => {
      if (key === ASSET_B_URL) bRequestedResolve()
    })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    fake.setOnRequest(null)
    datasourceConfig.data.zkfinSource = originalSource
    vi.clearAllMocks()
  })

  it('A 的 90 日请求进行中切到相邻 B：B 的当日读取与新 90 日区间均不出现 AbortError', async () => {
    const bRequested = new Promise<void>((resolve) => { bRequestedResolve = resolve })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/zkfin', name: 'Zkfin', component: { template: '<div />' } }],
    })
    await router.push('/zkfin?date=20261217')
    await router.isReady()
    wrapper = mount(ZkfinDashboard, {
      global: {
        plugins: [router, createPinia()],
        stubs: {
          DateStepper: true,
          AssetOverview: AssetOverviewStub,
          AnalysisRiskPortfolio: true,
        },
      },
    })
    await flushPromises()
    // A 的 90 日区间卡在 B（相邻日期）的 asset-report in-flight 上。
    await bRequested
    expect(fake.signals.filter((item) => item.url === ASSET_B_URL)).toHaveLength(1)

    await router.push('/zkfin?date=20261216')
    await flushPromises()
    await flushPromises()
    // 切日期后 loadDay(B) 先加入 pending，随后旧 range abort 不应取消共享请求。
    expect(fake.signals.filter((item) => item.url === ASSET_B_URL)).toHaveLength(1)

    fake.resolve(ASSET_B_URL, assetMd('2026-12-16', '1,100', '400', '700'))
    await flushPromises()
    await flushPromises()
    await flushPromises()

    const overview = wrapper.findComponent({ name: 'AssetOverview' })
    expect(overview.props('seriesError')).toBe('')
    expect(overview.props('ytdError')).toBe('')
    expect(overview.props('assetError')).toBeUndefined()
    expect(overview.props('rows')).toHaveLength(1)
    expect(overview.props('rows')[0]).toMatchObject({ date: '2026-12-16', totalAssets: 1100 })
    expect(overview.props('current')).toMatchObject({ date: '2026-12-16', totalAssets: 1100 })
    expect(wrapper.find('.request-error').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Aborted')
    const bSignal = fake.signals.find((item) => item.url === ASSET_B_URL)?.signal
    expect(bSignal?.aborted).toBe(false)
  })
})
