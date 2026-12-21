import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ElDatePicker } from 'element-plus'
import DateStepper from './DateStepper.vue'

function mountStepper(modelValue = '20261221') {
  return mount(DateStepper, { props: { modelValue } })
}

describe('DateStepper 日期选择', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('日期选择器只禁用未来日期，不按 catalog 锁定历史日期', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'))
    const wrapper = mountStepper('20261221')
    const picker = wrapper.findComponent(ElDatePicker)
    const disabledDate = picker.props('disabledDate') as (date: Date) => boolean
    expect(typeof disabledDate).toBe('function')
    expect(disabledDate(new Date(2026, 11, 14))).toBe(false)
    expect(disabledDate(new Date(2026, 11, 21))).toBe(false)
    expect(disabledDate(new Date(2026, 11, 22))).toBe(true)
  })

  it('后一日按钮在今天是上限时禁用，前一日正常回退', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'))
    const wrapper = mountStepper('20261221')
    const [prev, next] = wrapper.findAll('button')
    expect(next.attributes('disabled')).toBeDefined()
    await prev.trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['20261220'])

    const yesterday = mountStepper('20261220')
    const nextButton = yesterday.findAll('button')[1]
    expect(nextButton.attributes('disabled')).toBeUndefined()
    await nextButton.trigger('click')
    expect(yesterday.emitted('update:modelValue')?.[0]).toEqual(['20261221'])
  })

  it('手选 20261221 可触发查询，未来与非法值被防御性忽略', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'))
    const wrapper = mountStepper('20261214')
    const picker = wrapper.findComponent(ElDatePicker)

    picker.vm.$emit('update:modelValue', '20261221')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['20261221'])

    picker.vm.$emit('update:modelValue', '20261222')
    picker.vm.$emit('update:modelValue', '')
    picker.vm.$emit('update:modelValue', '2026-12-21')
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
  })
})
