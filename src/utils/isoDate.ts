/**
 * zkfin2027 页日期工具（YYYY-MM-DD 契约）。
 *
 * zkfin2027 的数据目录名即 YYYY-MM-DD，页面内部与 URL 都统一用该格式；
 * 旧 /zkfin 页沿用的紧凑日期（YYYYMMDD）只在 DateStepper 交互边界互转。
 */

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/
const COMPACT_RE = /^\d{8}$/
const MS_PER_DAY = 86400000

/** 校验 YYYY-MM-DD 是否为真实日历日（拒绝 2026-02-30 之类） */
export function isValidIsoDate(iso: string): boolean {
  if (!ISO_RE.test(iso)) return false
  const ms = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
  const back = new Date(ms).toISOString().slice(0, 10)
  return back === iso
}

/**
 * 解析 URL `?date=` 参数。
 *
 * 同时接受 `YYYY-MM-DD` 与 `YYYYMMDD` 两种格式，统一归一为 `YYYY-MM-DD`；
 * 非法或伪造日期返回空串，由调用方回落默认日期。
 */
export function parseZkfinDateParam(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const iso = ISO_RE.test(raw)
    ? raw
    : COMPACT_RE.test(raw)
      ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`
      : ''
  return isValidIsoDate(iso) ? iso : ''
}

/**
 * 北京时间（UTC+8）的今天，YYYY-MM-DD。
 *
 * 数据生成端按北京时间落盘日报，UTC 口径在东八区晚间会少算一天。
 */
export function todayBeijingIso(now = new Date()): string {
  return new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10)
}

/** 日期步进（UTC 天）；输入非法返回空串 */
export function shiftIsoDate(iso: string, delta: number): string {
  if (!isValidIsoDate(iso)) return ''
  const ms = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
  return new Date(ms + delta * MS_PER_DAY).toISOString().slice(0, 10)
}

/**
 * 截至 endIso（含）往前 count 个连续日历日，升序。
 *
 * 去掉 index.json 后没有「可用日期列表」，历史窗口按日历连续生成，
 * 无数据的日期由请求 404 自然跳过。
 */
export function recentIsoDates(endIso: string, count: number): string[] {
  if (!isValidIsoDate(endIso) || count <= 0) return []
  const dates: string[] = []
  let cursor = endIso
  for (let i = 0; i < count; i += 1) {
    dates.unshift(cursor)
    const next = shiftIsoDate(cursor, -1)
    if (!next) break
    cursor = next
  }
  return dates
}
