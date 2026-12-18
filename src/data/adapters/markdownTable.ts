import type { CsvRow } from './parse'

/** 按未转义竖线拆分 Markdown 单元格；\||\| 保留在原文中。 */
function splitRow(line: string): string[] {
  const text = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells: string[] = []
  let current = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '\\' && text[index + 1] === '|') {
      current += '|'
      index += 1
    } else if (char === '|') {
      cells.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  cells.push(current.trim())
  return cells
}

function isSeparator(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')))
}

/**
 * 读取自动生成的单表 Markdown 数据镜像。
 * 只解析表头明确的数据表，不从自由叙述句抽取指标。
 */
export function parseMarkdownTable(markdown: string | null): CsvRow[] {
  if (!markdown) return []
  const lines = markdown.replace(/^﻿/, '').split(/\r?\n/)
  for (let index = 0; index + 1 < lines.length; index += 1) {
    if (!lines[index].trim().startsWith('|')) continue
    const headers = splitRow(lines[index])
    if (!isSeparator(splitRow(lines[index + 1]))) continue

    const rows: CsvRow[] = []
    for (let cursor = index + 2; cursor < lines.length; cursor += 1) {
      const line = lines[cursor].trim()
      if (!line.startsWith('|')) break
      const cells = splitRow(line)
      const row: CsvRow = {}
      headers.forEach((header, column) => {
        if (header) row[header] = cells[column] ?? ''
      })
      rows.push(row)
    }
    return rows
  }
  return []
}
