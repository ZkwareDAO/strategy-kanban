import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildIndex, listReportDates, prepareDataDir, writeIndex } from './zkfin2027-data.mjs'

const roots = []

function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'zkfin2027-data-'))
  roots.push(root)
  return root
}

function addDate(root, date, withReport = true) {
  const dir = join(root, date)
  mkdirSync(dir, { recursive: true })
  if (withReport) writeFileSync(join(dir, 'report.json'), '{"ok":true}\n', 'utf8')
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('zkfin2027-data 脚本', () => {
  it('只列出含 report.json 的日期目录并升序排列', () => {
    const source = join(makeRoot(), 'reports')
    addDate(source, '2026-12-25')
    addDate(source, '2026-12-23')
    addDate(source, '2026-12-24', false)
    mkdirSync(join(source, 'archive-0115'), { recursive: true })
    writeFileSync(join(source, 'notes.txt'), 'x', 'utf8')

    expect(listReportDates(source)).toEqual(['2026-12-23', '2026-12-25'])
    expect(listReportDates(join(source, 'missing'))).toEqual([])
  })

  it('buildIndex / writeIndex 生成 dates 与 latest', () => {
    const dir = join(makeRoot(), 'out')
    expect(buildIndex(['2026-12-25', '2026-12-23', '2026-12-25'])).toEqual({
      dates: ['2026-12-23', '2026-12-25'],
      latest: '2026-12-25',
    })
    const index = writeIndex(dir, ['2026-12-25', '2026-12-23'])
    expect(index.latest).toBe('2026-12-25')
    expect(JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))).toEqual({
      dates: ['2026-12-23', '2026-12-25'],
      latest: '2026-12-25',
    })
  })

  it('prepareDataDir 生成 index.json 并链接日期目录，不改动源目录', () => {
    const root = makeRoot()
    const source = join(root, 'reports')
    const target = join(root, 'public', 'zkfin2027-data')
    addDate(source, '2026-12-24')
    addDate(source, '2026-12-25')

    const result = prepareDataDir({ sourceDir: source, targetDir: target })

    expect(result.dates).toEqual(['2026-12-24', '2026-12-25'])
    expect(result.linked).toBe(2)
    expect(JSON.parse(readFileSync(join(target, 'index.json'), 'utf8'))).toEqual({
      dates: ['2026-12-24', '2026-12-25'],
      latest: '2026-12-25',
    })
    expect(existsSync(join(target, '2026-12-25', 'report.json'))).toBe(true)
    expect(existsSync(join(source, 'index.json'))).toBe(false)

    const second = prepareDataDir({ sourceDir: source, targetDir: target })
    expect(second.linked).toBe(0)
    expect(second.skipped).toEqual(['2026-12-24', '2026-12-25'])
  })

  it('源目录没有有效日期时报错', () => {
    const root = makeRoot()
    const source = join(root, 'empty')
    mkdirSync(source, { recursive: true })
    expect(() => prepareDataDir({ sourceDir: source, targetDir: join(root, 'out') })).toThrow(
      'YYYY-MM-DD/report.json',
    )
  })
})
