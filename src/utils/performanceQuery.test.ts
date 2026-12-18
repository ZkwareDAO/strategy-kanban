import { describe, expect, it } from 'vitest'
import { parsePerformanceQuery } from './performanceQuery'

describe('区间统计 URL 状态恢复', () => {
  it('显式 from/to/modes 优先解析', () => {
    expect(parsePerformanceQuery({
      from: '2026-12-01',
      to: '2026-12-18',
      modes: 'smoking',
    })).toEqual({
      range: ['2026-12-01', '2026-12-18'],
      modes: ['smoking'],
    })
  })

  it('支持逗号分隔的两个模式并去重', () => {
    expect(parsePerformanceQuery({ modes: 'live,smoking,live' }).modes).toEqual([
      'live', 'smoking',
    ])
  })

  it('非法日期、反向区间和未知模式回退为 null', () => {
    expect(parsePerformanceQuery({ from: 'bad', to: '2026-12-18' }).range).toBeNull()
    expect(parsePerformanceQuery({
      from: '2026-12-19', to: '2026-12-18', modes: 'unknown',
    })).toEqual({ range: null, modes: null })
  })
})
