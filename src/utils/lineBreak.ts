/**
 * 换行文本拆分工具
 *
 * zkfin 数据里的自由文本用 `<br>`/`<br/>`/`<br />`/`</br>`（历史数据也有 `</br>`
 * 这类非标准写法）连接多条明细。页面不能把标签原样显示，也不能直接当 HTML 插入，
 * 故统一先按换行标签与纯文本换行拆成行，再由模板逐行插值渲染。
 */

const LINE_BREAK_TAG_RE = /<br\s*\/?>|<\/br\s*>/gi

/**
 * 把含换行标签或换行符的文本拆成非空行。
 *
 * @param text 待渲染文本；非字符串/空值返回空数组
 * @returns 去首尾空白、去空行后的文本行
 */
export function splitLineBreakLines(text: unknown): string[] {
  if (typeof text !== 'string' || text === '') return []
  return text
    .replace(/\r\n?/g, '\n')
    .replace(LINE_BREAK_TAG_RE, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}
