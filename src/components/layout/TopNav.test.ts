import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import TopNav from './TopNav.vue'
import { useAppStore } from '@/stores/app'
import { datasourceConfig } from '@/data/config'

const routes = [
  { path: '/', name: 'Home', component: { template: '<div />' } },
  { path: '/strategy', name: 'Strategy', component: { template: '<div />' } },
  { path: '/zkfin', name: 'Zkfin', component: { template: '<div />' } },
  { path: '/zkfin2027', name: 'Zkfin2027', component: { template: '<div />' } },
]

const wrappers: VueWrapper[] = []
const originalZkfinFeature = datasourceConfig.features.zkfin

async function mountAt(path: string, date = '') {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  await router.isReady()
  const pinia = createPinia()
  if (date) useAppStore(pinia).setDate(date)
  const wrapper = mount(TopNav, { global: { plugins: [router, pinia] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

function navLink(wrapper: VueWrapper, text: string) {
  return wrapper.findAll('.nav-link').find((link) => link.text() === text)
}

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  datasourceConfig.features.zkfin = originalZkfinFeature
})

describe('TopNav zkfin2027 入口', () => {
  it('导航包含 zkfin2027 链接，并正确高亮新旧页面', async () => {
    const oldPage = await mountAt('/zkfin')
    const oldLink = navLink(oldPage, 'zkfin')
    const newLinkOnOldPage = navLink(oldPage, 'zkfin2027')
    expect(oldLink?.classes()).toContain('active')
    expect(newLinkOnOldPage?.classes()).not.toContain('active')
    expect(newLinkOnOldPage?.attributes('href')).toBe('/zkfin2027')
    expect(oldPage.find('.refresh-btn').exists()).toBe(true)

    const newPage = await mountAt('/zkfin2027', '20261225')
    const newLink = navLink(newPage, 'zkfin2027')
    const oldLinkOnNewPage = navLink(newPage, 'zkfin')
    expect(newLink?.classes()).toContain('active')
    expect(oldLinkOnNewPage?.classes()).not.toContain('active')
    expect(newPage.find('.refresh-btn').exists()).toBe(false)
    expect(newPage.find('.data-date').exists()).toBe(false)
  })

  it('features.zkfin=false 时保留 zkfin2027 入口', async () => {
    datasourceConfig.features.zkfin = false
    const wrapper = await mountAt('/zkfin2027')
    expect(navLink(wrapper, 'zkfin2027')).toBeTruthy()
    expect(navLink(wrapper, 'zkfin')).toBeUndefined()
  })
})
