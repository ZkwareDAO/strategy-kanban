#!/usr/bin/env node
/**
 * zkfin2027 报告目录映射与 index.json 生成脚本。
 *
 * 默认把 reports/<YYYY-MM-DD> 各日期目录以符号链接（Windows 为 junction）
 * 挂到 public/zkfin2027-data/，并在目标目录写入 index.json（gitignored，不提交数据）。
 * 不改写源 reports 目录；页面只读 <base>/index.json 与 <base>/<date>/report.json。
 *
 * 用法：
 *   node scripts/zkfin2027-data.mjs --source D:/wsl_cache/workspace/zkfin2027/data/reports
 *   ZKFIN2027_REPORTS_DIR=... node scripts/zkfin2027-data.mjs
 *   node scripts/zkfin2027-data.mjs --index-only <reportsDir>   # 运维同步后在目标目录生成 index.json
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function pathExists(path) {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

export function listReportDates(sourceDir) {
  if (!sourceDir) return []
  const root = resolve(sourceDir)
  if (!existsSync(root) || !statSync(root).isDirectory()) return []
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && DATE_RE.test(entry.name) &&
      existsSync(join(root, entry.name, 'report.json')))
    .map((entry) => entry.name)
    .sort()
}

export function buildIndex(dates) {
  const sorted = [...new Set(dates)].sort()
  return { dates: sorted, latest: sorted.at(-1) ?? '' }
}

export function writeIndex(dir, dates) {
  const target = resolve(dir)
  mkdirSync(target, { recursive: true })
  const index = buildIndex(dates)
  writeFileSync(join(target, 'index.json'), `${JSON.stringify(index, null, 2)}\n`, 'utf8')
  return index
}

export function prepareDataDir({ sourceDir, targetDir }) {
  const source = resolve(sourceDir)
  const target = resolve(targetDir)
  const dates = listReportDates(source)
  if (dates.length === 0) {
    throw new Error(`未在 ${source} 找到日期目录（YYYY-MM-DD/report.json）`)
  }
  mkdirSync(target, { recursive: true })
  const index = writeIndex(target, dates)
  let linked = 0
  const skipped = []
  for (const date of dates) {
    const linkPath = join(target, date)
    if (pathExists(linkPath)) {
      skipped.push(date)
      continue
    }
    symlinkSync(join(source, date), linkPath, process.platform === 'win32' ? 'junction' : 'dir')
    linked += 1
  }
  return { dates, index, linked, skipped }
}

function parseArgs(argv) {
  const options = { source: '', target: '', indexOnly: '', help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--source') {
      options.source = argv[index + 1] ?? ''
      index += 1
    } else if (arg === '--target') {
      options.target = argv[index + 1] ?? ''
      index += 1
    } else if (arg === '--index-only') {
      options.indexOnly = argv[index + 1] ?? ''
      index += 1
    } else if (arg === '--help' || arg === '-h') {
      options.help = true
    } else {
      throw new Error(`未知参数: ${arg}`)
    }
  }
  return options
}

const HELP = `zkfin2027 数据映射脚本

用法:
  node scripts/zkfin2027-data.mjs [--source <reportsDir>] [--target <dir>]
  node scripts/zkfin2027-data.mjs --index-only <reportsDir>

选项:
  --source <dir>   新版 zkfin2027 的 data/reports 目录（默认取 ZKFIN2027_REPORTS_DIR）
  --target <dir>   输出目录（默认 public/zkfin2027-data）
  --index-only     只扫描日期目录并在指定目录写 index.json（运维同步后用）
  -h, --help       显示本帮助
`

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }
  if (options.indexOnly) {
    const dir = resolve(options.indexOnly)
    const dates = listReportDates(dir)
    const index = writeIndex(dir, dates)
    console.log(`[zkfin2027-data] ${dir}/index.json：${index.dates.length} 个日期，latest=${index.latest || '无'}`)
    return
  }
  const source = options.source || process.env.ZKFIN2027_REPORTS_DIR || ''
  if (!source) {
    throw new Error('缺少 --source 或环境变量 ZKFIN2027_REPORTS_DIR。\n\n' + HELP)
  }
  const target = options.target || join(process.cwd(), 'public', 'zkfin2027-data')
  const result = prepareDataDir({ sourceDir: source, targetDir: target })
  console.log(`[zkfin2027-data] 源：${resolve(source)} → 目标：${resolve(target)}`)
  console.log(`[zkfin2027-data] index.json：${result.dates.length} 个日期，latest=${result.index.latest}`)
  console.log(
    `[zkfin2027-data] 新建链接 ${result.linked} 个` +
      `${result.skipped.length ? `，跳过已存在 ${result.skipped.join(', ')}` : ''}`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
}
