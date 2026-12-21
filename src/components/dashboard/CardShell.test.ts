import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CardShell from './CardShell.vue'

function card(status: 'loading' | 'ready' | 'error', hasData = true) {
  return { status, hasData, data: null, error: status === 'error' ? '读取失败' : undefined }
}

describe('首页卡片状态', () => {
  it('loading 保留骨架占位', () => {
    const wrapper = mount(CardShell, {
      props: { title: 'A', card: card('loading') },
      global: { stubs: { RouterLink: true } },
    })
    expect(wrapper.find('.skeleton').exists()).toBe(true)
  })

  it('error 显示错误和重试，不被无数据逻辑隐藏', async () => {
    const wrapper = mount(CardShell, {
      props: { title: 'A', card: card('error') },
      global: { stubs: { RouterLink: true } },
    })
    expect(wrapper.text()).toContain('读取失败')
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('只有 ready 且无数据时隐藏卡片', () => {
    const wrapper = mount(CardShell, {
      props: { title: 'A', card: card('ready', false) },
      global: { stubs: { RouterLink: true } },
    })
    expect(wrapper.find('.dashboard-card').exists()).toBe(false)
  })

  it('传 emptyText 时 ready 无数据渲染占位卡并保留标题与链接', () => {
    const wrapper = mount(CardShell, {
      props: {
        title: 'A · 策略每日收益',
        card: card('ready', false),
        emptyText: '当日无数据',
        linkTo: '/strategy',
        linkText: '查看每日收益',
      },
      slots: { default: '<div class="should-not-render">内容</div>' },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    })
    expect(wrapper.find('.dashboard-card').exists()).toBe(true)
    expect(wrapper.text()).toContain('A · 策略每日收益')
    expect(wrapper.text()).toContain('查看每日收益')
    expect(wrapper.find('.card-empty').text()).toBe('当日无数据')
    expect(wrapper.find('.should-not-render').exists()).toBe(false)
  })

  it('传 emptyText 时 loading/error 仍优先显示骨架与错误', () => {
    const loading = mount(CardShell, {
      props: { title: 'A', card: card('loading'), emptyText: '当日无数据' },
      global: { stubs: { RouterLink: true } },
    })
    expect(loading.find('.skeleton').exists()).toBe(true)
    expect(loading.find('.card-empty').exists()).toBe(false)

    const failed = mount(CardShell, {
      props: { title: 'A', card: card('error'), emptyText: '当日无数据' },
      global: { stubs: { RouterLink: true } },
    })
    expect(failed.text()).toContain('读取失败')
    expect(failed.find('.card-empty').exists()).toBe(false)
  })
})
