import { describe, expect, it } from 'vitest'
import { formatPct } from './numberFormat'

describe('formatPct', () => {
  it('pnl_pct 按比率小数格式化：0.05 => 5.00%', () => {
    expect(formatPct(0.05)).toBe('5.00%')
    expect(formatPct(-0.0125, true)).toBe('-1.25%')
    expect(formatPct(null)).toBe('—')
  })
})
