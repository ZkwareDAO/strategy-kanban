import { describe, expect, it } from 'vitest'
import { splitLineBreakLines } from './lineBreak'

describe('splitLineBreakLines 换行拆分', () => {
  it('识别 <br>、<br/>、<br />、</br> 并大小写不敏感', () => {
    expect(splitLineBreakLines('余额 A<br>余额 B')).toEqual(['余额 A', '余额 B'])
    expect(splitLineBreakLines('余额 A<br/>余额 B')).toEqual(['余额 A', '余额 B'])
    expect(splitLineBreakLines('余额 A<br />余额 B')).toEqual(['余额 A', '余额 B'])
    expect(splitLineBreakLines('余额 A</br>余额 B')).toEqual(['余额 A', '余额 B'])
    expect(splitLineBreakLines('A<BR>B<Br/>C<br />D</BR>E')).toEqual(['A', 'B', 'C', 'D', 'E'])
  })

  it('连续标签与空行折叠，不产生空行', () => {
    expect(splitLineBreakLines('A<br><br/>B<br /> <br>C')).toEqual(['A', 'B', 'C'])
    expect(splitLineBreakLines('<br>A<br>')).toEqual(['A'])
  })

  it('纯文本 \\n、\\r\\n、\\r 按行拆分', () => {
    expect(splitLineBreakLines('A\nB\r\nC\rD')).toEqual(['A', 'B', 'C', 'D'])
    expect(splitLineBreakLines('A\n\nB')).toEqual(['A', 'B'])
  })

  it('每行去除首尾空白，混合标签与换行', () => {
    expect(splitLineBreakLines('  第一行  <br/>\n  第二行\t</bR>\r\n 第三行  ')).toEqual([
      '第一行',
      '第二行',
      '第三行',
    ])
  })

  it('普通文本不拆分，保留行内内容', () => {
    expect(splitLineBreakLines('一条普通风险提示')).toEqual(['一条普通风险提示'])
    expect(splitLineBreakLines('包含 <b> 与 & 文本')).toEqual(['包含 <b> 与 & 文本'])
  })

  it('空值、空白与非法输入返回空数组', () => {
    expect(splitLineBreakLines('')).toEqual([])
    expect(splitLineBreakLines('   \n \t ')).toEqual([])
    expect(splitLineBreakLines('<br/><br />')).toEqual([])
    expect(splitLineBreakLines(null)).toEqual([])
    expect(splitLineBreakLines(undefined)).toEqual([])
    expect(splitLineBreakLines(123)).toEqual([])
  })
})
