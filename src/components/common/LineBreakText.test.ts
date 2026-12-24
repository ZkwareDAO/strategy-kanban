import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LineBreakText from './LineBreakText.vue'

describe('LineBreakText 文本按行渲染', () => {
  it('每条明细独立一行，行间生成 <br>，不出现字面标签', () => {
    const wrapper = mount(LineBreakText, {
      props: { text: 'USDT 100<br/>USDT 200</br>BTC 0.5<br />FIL 10' },
    })
    expect(wrapper.findAll('br')).toHaveLength(3)
    expect(wrapper.text()).toBe('USDT 100USDT 200BTC 0.5FIL 10')
    expect(wrapper.text()).not.toContain('<br')
    expect(wrapper.text()).not.toContain('</br')
    expect(wrapper.html()).not.toContain('&lt;br')
  })

  it('纯文本换行与大小写标签均按行渲染', () => {
    const wrapper = mount(LineBreakText, { props: { text: '第一行\n第二行<BR>第三行' } })
    expect(wrapper.findAll('br')).toHaveLength(2)
    expect(wrapper.text()).toBe('第一行第二行第三行')
  })

  it('HTML/脚本作为纯文本展示，不生成元素', () => {
    const wrapper = mount(LineBreakText, {
      props: { text: '<img src=x onerror=alert(1)><br><script>alert(2)</script>' },
    })
    expect(wrapper.findAll('img')).toHaveLength(0)
    expect(wrapper.findAll('script')).toHaveLength(0)
    expect(wrapper.findAll('br')).toHaveLength(1)
    expect(wrapper.text()).toBe('<img src=x onerror=alert(1)><script>alert(2)</script>')
    expect(wrapper.html()).toContain('&lt;img')
    expect(wrapper.html()).toContain('&lt;script&gt;')
  })

  it('空值渲染为空内容', () => {
    const wrapper = mount(LineBreakText, { props: { text: null } })
    expect(wrapper.findAll('br')).toHaveLength(0)
    expect(wrapper.text()).toBe('')
  })
})
