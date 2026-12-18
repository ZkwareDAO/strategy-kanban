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
})
