import { describe, expect, it } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { createW10Router } from './index'

async function makeRouter() {
  const router = createW10Router(createMemoryHistory())
  await router.push('/')
  await router.isReady()
  return router
}

describe('W10 路由兼容', () => {
  it('注册首页、策略看板、zkfin 与 zkfin2027', async () => {
    const router = await makeRouter()
    expect(router.resolve('/').name).toBe('Home')
    expect(router.resolve('/strategy').name).toBe('Strategy')
    expect(router.resolve('/zkfin').name).toBe('Zkfin')
    expect(router.resolve('/zkfin2027').name).toBe('Zkfin2027')
  }, 20000)

  it.each([
    ['replay', 'replay'],
    ['performance', 'performance'],
    ['backtest', 'discovery'],
    ['live', 'live'],
    ['strategy', 'live'],
    ['discovery', 'discovery'],
  ])('旧 /?tab=%s 跳到 /strategy?tab=%s', async (oldTab, newTab) => {
    const router = await makeRouter()
    await router.push({ path: '/', query: { tab: oldTab, date: '20261218', from: 'x' } })
    expect(router.currentRoute.value.path).toBe('/strategy')
    expect(router.currentRoute.value.query).toMatchObject({
      tab: newTab,
      date: '20261218',
      from: 'x',
    })
  }, 20000)

  it('无 tab 的根路径保持新首页', async () => {
    const router = await makeRouter()
    await router.push({ path: '/', query: { date: '20261218' } })
    expect(router.currentRoute.value.name).toBe('Home')
    expect(router.currentRoute.value.query.date).toBe('20261218')
  })

  it('详情页原路径保持不变', async () => {
    const router = await makeRouter()
    expect(router.resolve('/detail-v2/BTC/USDT').name).toBe('TokenDetailV2')
    expect(router.resolve('/performance-detail/BTC').name).toBe('PerformanceDetail')
    expect(router.resolve('/backtest-token-list').name).toBe('BacktestTokenList')
    expect(router.resolve('/replay-token-list').name).toBe('ReplayTokenList')
  })
})
