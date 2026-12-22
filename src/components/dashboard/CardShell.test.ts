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

  it('只有 ready 且无数据时整卡不渲染（无占位灰框）', () => {
    const wrapper = mount(CardShell, {
      props: { title: 'A', card: card('ready', false) },
      slots: { default: '<div class="should-not-render">内容</div>' },
      global: { stubs: { RouterLink: true } },
    })
    expect(wrapper.find('.dashboard-card').exists()).toBe(false)
    expect(wrapper.find('.card-empty').exists()).toBe(false)
    expect(wrapper.find('.should-not-render').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
  })

  it('ready 且有数据时正常渲染卡片内容', () => {
    const wrapper = mount(CardShell, {
      props: { title: '策略每日收益', card: card('ready', true) },
      slots: { default: '<div class="slot-content">内容</div>' },
      global: { stubs: { RouterLink: true } },
    })
    expect(wrapper.find('.dashboard-card').exists()).toBe(true)
    expect(wrapper.find('h2').text()).toBe('策略每日收益')
    expect(wrapper.find('.slot-content').exists()).toBe(true)
  })
})
