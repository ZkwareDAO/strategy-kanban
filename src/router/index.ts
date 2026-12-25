import {
  createRouter,
  createWebHistory,
  type RouteLocationNormalized,
  type RouteRecordRaw,
  type RouterHistory,
} from 'vue-router'

const LEGACY_TABS: Record<string, string> = {
  strategy: 'live',
  live: 'live',
  replay: 'replay',
  performance: 'performance',
  backtest: 'discovery',
  discovery: 'discovery',
}

export const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'Home',
    component: () => import('@/views/DailyDashboard.vue'),
    meta: { nav: 'home' },
  },
  {
    path: '/strategy',
    name: 'Strategy',
    component: () => import('@/views/StrategyOverview.vue'),
    meta: { nav: 'strategy' },
  },
  {
    path: '/zkfin',
    name: 'Zkfin',
    component: () => import('@/views/ZkfinDashboard.vue'),
    meta: { nav: 'zkfin' },
  },
  {
    path: '/zkfin2027',
    name: 'Zkfin2027',
    component: () => import('@/views/Zkfin2027.vue'),
    meta: { nav: 'zkfin2027' },
  },
  {
    path: '/detail/:strategy/:symbol',
    name: 'TokenDetail',
    component: () => import('@/views/TokenDetail.vue'),
    props: true,
  },
  {
    path: '/detail-v2/:strategy/:symbol',
    name: 'TokenDetailV2',
    component: () => import('@/views/TokenDetailV2.vue'),
    props: true,
  },
  {
    path: '/backtest-detail/:strategy/:symbol',
    name: 'BacktestDetail',
    component: () => import('@/views/BacktestDetail.vue'),
    props: true,
  },
  {
    path: '/performance-detail/:strategyName',
    name: 'PerformanceDetail',
    component: () => import('@/views/PerformanceDetail.vue'),
    props: true,
  },
  {
    path: '/backtest-token-list',
    name: 'BacktestTokenList',
    component: () => import('@/views/BacktestTokenList.vue'),
  },
  {
    path: '/replay-token-list',
    name: 'ReplayTokenList',
    component: () => import('@/views/ReplayTokenList.vue'),
  },
]

export function legacyStrategyRedirect(to: RouteLocationNormalized) {
  if (to.path !== '/' || typeof to.query.tab !== 'string') return undefined
  const tab = LEGACY_TABS[to.query.tab]
  if (!tab) return undefined
  return {
    name: 'Strategy',
    query: { ...to.query, tab },
    replace: true,
  }
}

export function createW10Router(history: RouterHistory) {
  const router = createRouter({ history, routes })
  router.beforeEach((to) => legacyStrategyRedirect(to))
  return router
}

const router = createW10Router(createWebHistory(import.meta.env.BASE_URL))

export default router
