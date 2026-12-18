import type { SelectableMode } from './modeFilter'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MODES: SelectableMode[] = ['live', 'smoking']

export interface PerformanceQueryState {
  range: [string, string] | null
  modes: SelectableMode[] | null
}

export function parsePerformanceQuery(query: Record<string, unknown>): PerformanceQueryState {
  const from = query.from
  const to = query.to
  let range: [string, string] | null = null
  if (
    typeof from === 'string' && typeof to === 'string' &&
    ISO_DATE_RE.test(from) && ISO_DATE_RE.test(to) && from <= to
  ) {
    range = [from, to]
  }

  let modes: SelectableMode[] | null = null
  if (typeof query.modes === 'string') {
    const parsed = query.modes
      .split(',')
      .filter((mode): mode is SelectableMode => MODES.includes(mode as SelectableMode))
    modes = [...new Set(parsed)]
    if (modes.length === 0) modes = null
  }

  return { range, modes }
}
