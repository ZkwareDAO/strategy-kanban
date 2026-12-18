import type { CsvRow } from './parse'

/** 末尾 | 前连续反斜杠为偶数时才是外层分隔符；奇数表示被转义的竖线。 */
function hasTrailingOuterPipe(text: string): boolean {
  if (!text.endsWith('|')) return false
  let backslashes = 0
  for (let index = text.length - 2; index >= 0 && text[index] === '\\'; index -= 1) {
    backslashes += 1
  }
  return backslashes % 2 === 0
}

/** 按未转义竖线拆分 Markdown 单元格；\| 还原为 |，\\ 还原为 \。 */
function splitRow(line: string): string[] {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (hasTrailingOuterPipe(text)) text = text.slice(0, -1)
  const cells: string[] = []
  let current = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '\\' && (text[index + 1] === '|' || text[index + 1] === '\\')) {
      current += text[index + 1]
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
      const rawCells = splitRow(line)
      // 未转义的竖线会让行多出单元格；并回最后一列，避免静默丢内容。
      const cells = headers.length > 0 && rawCells.length > headers.length
        ? [
          ...rawCells.slice(0, headers.length - 1),
          rawCells.slice(headers.length - 1).join(' | '),
        ]
        : rawCells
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
