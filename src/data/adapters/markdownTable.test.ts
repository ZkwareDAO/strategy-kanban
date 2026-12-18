import { describe, expect, it } from 'vitest'
import { parseMarkdownTable } from './markdownTable'

describe('Markdown 数据表解析', () => {
  it('处理 BOM、列顺序变化、空单元格和千分位原文', () => {
    const text = '﻿| net_assets | Date | total | total_debts |\n| --- | --- | --- | --- |\n| 800,000 | 2026-12-17 | 1,200,000 |  |\n'
    const rows = parseMarkdownTable(text)
    expect(rows).toEqual([{
      net_assets: '800,000',
      Date: '2026-12-17',
      total: '1,200,000',
      total_debts: '',
    }])
  })

  it('保留 <br> 并还原转义竖线，不错误拆列', () => {
    const text = [
      '| 风险编号 | 风险内容 |',
      '| --- | --- |',
      '| risk-a | 第一行<br>第二行 \\| 仍在同一单元格 |',
    ].join('\n')
    const rows = parseMarkdownTable(text)
    expect(rows).toHaveLength(1)
    expect(rows[0]['风险编号']).toBe('risk-a')
    expect(rows[0]['风险内容']).toContain('<br>')
    expect(rows[0]['风险内容']).toContain('| 仍在同一单元格')
  })

  it('没有合法表头时分隔线的普通文本不当作数据表', () => {
    expect(parseMarkdownTable('一段分析文字\n\n- 条目')).toEqual([])
  })

  it('行尾转义竖线、反斜杠转义与多余单元格不丢内容', () => {
    const text = [
      '| 风险编号 | 风险内容 |',
      '| --- | --- |',
      '| risk-trailing | 行尾转义 \\|',
      '| risk-extra | 前半 \\| 后半 |',
      '| risk-backslash | path\\\\| tail |',
    ].join('\n')
    const rows = parseMarkdownTable(text)
    expect(rows[0]['风险内容']).toBe('行尾转义 |')
    expect(rows[1]['风险内容']).toBe('前半 | 后半')
    expect(rows[2]['风险内容']).toBe('path\\ | tail')
  })
})
