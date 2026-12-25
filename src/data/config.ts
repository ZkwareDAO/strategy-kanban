import rawConfig from '../../datasource.config.json'
import { DEFAULT_PATHS, type OverridablePathKey } from './contract'

export type ZkfinSource = 'normalized' | 'legacy-markdown'

export interface DatasourceDataConfig {
  workspaceBaseUrl: string
  frontendBaseUrl: string
  klineBaseUrl: string
  zkfinBaseUrl: string
  zkfin2027BaseUrl: string
  /** normalized=zkfin-data 契约；legacy-markdown=真实 CSV/生成 Markdown 表 */
  zkfinSource: ZkfinSource
}

export interface DatasourceRefreshConfig {
  enabled: boolean
  /** 开发默认 30 秒；该间隔仍待需求 #4 拍板，部署前必须确认 */
  intervalMs: number
  probeCacheBust: boolean
}

export interface DatasourceFeaturesConfig {
  zkfin: boolean
}

export interface DatasourceKlineConfig {
  basePeriod: string
  preferAggregate: boolean
  defaultTimeframe: string
  maxWarmupDays: number
  cacheEntries: number
}

export type DatasourcePaths = Record<OverridablePathKey, string> & {
  overrides: Partial<Record<OverridablePathKey, string>>
}

export interface DatasourceConfig {
  data: DatasourceDataConfig
  kline: DatasourceKlineConfig
  paths: DatasourcePaths
  refresh: DatasourceRefreshConfig
  features: DatasourceFeaturesConfig
}

/** 环境变量覆盖项，便于不同部署环境指向不同数据根 */
export interface DatasourceEnv {
  frontendBaseUrl?: string
  klineBaseUrl?: string
  zkfinBaseUrl?: string
  zkfin2027BaseUrl?: string
  zkfinSource?: string
  refreshIntervalMs?: number
}

export const DEFAULT_CONFIG: DatasourceConfig = {
  data: {
    workspaceBaseUrl: '/zkfin-workspace',
    frontendBaseUrl: '/zkfin-workspace/frontend-data',
    klineBaseUrl: '/zkfin-workspace/kline-data',
    zkfinBaseUrl: '/zkfin-workspace/zkfin-data',
    zkfin2027BaseUrl: '/zkfin2027-data',
    zkfinSource: 'legacy-markdown',
  },
  kline: {
    basePeriod: '1m',
    preferAggregate: true,
    defaultTimeframe: '5m',
    maxWarmupDays: 120,
    cacheEntries: 8,
  },
  paths: {
    ...DEFAULT_PATHS,
    overrides: {},
  },
  refresh: {
    enabled: true,
    // 待拍板 #4：仅作为本地开发默认，不代表生产验收间隔
    intervalMs: 30000,
    probeCacheBust: true,
  },
  features: {
    zkfin: true,
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pickString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback
}

function pickPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function pickNonNegativeNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback
}

function resolveDomain(workspace: string, domain: string): string {
  return workspace ? `${workspace}/${domain}` : `/${domain}`
}

function pickOverrides(value: unknown): Partial<Record<OverridablePathKey, string>> {
  if (!isRecord(value)) return {}
  const overrides: Partial<Record<OverridablePathKey, string>> = {}
  for (const [key, raw] of Object.entries(value)) {
    if (key in DEFAULT_PATHS && typeof raw === 'string' && raw.trim() !== '') {
      overrides[key as OverridablePathKey] = raw
    }
  }
  return overrides
}

/**
 * 将用户配置与默认值合并。
 *
 * 任何缺失、类型错误或非正整数的值都回退默认值；env 覆盖优先于配置文件。
 * 纯函数，便于测试。
 */
export function normalizeConfig(raw: unknown, env: DatasourceEnv = {}): DatasourceConfig {
  const source = isRecord(raw) ? raw : {}
  const data = isRecord(source.data) ? source.data : {}
  const kline = isRecord(source.kline) ? source.kline : {}
  const paths = isRecord(source.paths) ? source.paths : {}
  const refresh = isRecord(source.refresh) ? source.refresh : {}
  const features = isRecord(source.features) ? source.features : {}

  const workspaceBaseUrl =
    typeof data.workspaceBaseUrl === 'string'
      ? data.workspaceBaseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_CONFIG.data.workspaceBaseUrl
  const defaultFrontend = resolveDomain(workspaceBaseUrl, 'frontend-data')
  const defaultKline = resolveDomain(workspaceBaseUrl, 'kline-data')
  const defaultZkfin = resolveDomain(workspaceBaseUrl, 'zkfin-data')

  const resolvedPaths = { ...DEFAULT_PATHS }
  for (const key of Object.keys(DEFAULT_PATHS) as OverridablePathKey[]) {
    resolvedPaths[key] = pickString(paths[key], DEFAULT_PATHS[key])
  }

  return {
    data: {
      workspaceBaseUrl,
      frontendBaseUrl: pickString(
        env.frontendBaseUrl ?? data.frontendBaseUrl,
        defaultFrontend,
      ),
      klineBaseUrl: pickString(env.klineBaseUrl ?? data.klineBaseUrl, defaultKline),
      zkfinBaseUrl: pickString(env.zkfinBaseUrl ?? data.zkfinBaseUrl, defaultZkfin),
      zkfin2027BaseUrl: pickString(
        env.zkfin2027BaseUrl ?? data.zkfin2027BaseUrl,
        DEFAULT_CONFIG.data.zkfin2027BaseUrl,
      ),
      zkfinSource: (env.zkfinSource ?? data.zkfinSource) === 'normalized'
        ? 'normalized'
        : 'legacy-markdown',
    },
    kline: {
      basePeriod: pickString(kline.basePeriod, DEFAULT_CONFIG.kline.basePeriod),
      preferAggregate: pickBoolean(kline.preferAggregate, DEFAULT_CONFIG.kline.preferAggregate),
      defaultTimeframe: pickString(
        kline.defaultTimeframe,
        DEFAULT_CONFIG.kline.defaultTimeframe,
      ),
      maxWarmupDays: pickPositiveNumber(
        kline.maxWarmupDays,
        DEFAULT_CONFIG.kline.maxWarmupDays,
      ),
      cacheEntries: pickPositiveNumber(kline.cacheEntries, DEFAULT_CONFIG.kline.cacheEntries),
    },
    paths: {
      ...resolvedPaths,
      overrides: pickOverrides(paths.overrides),
    },
    refresh: {
      enabled: pickBoolean(refresh.enabled, DEFAULT_CONFIG.refresh.enabled),
      intervalMs: pickNonNegativeNumber(
        env.refreshIntervalMs ?? refresh.intervalMs,
        DEFAULT_CONFIG.refresh.intervalMs,
      ),
      probeCacheBust: pickBoolean(
        refresh.probeCacheBust,
        DEFAULT_CONFIG.refresh.probeCacheBust,
      ),
    },
    features: {
      zkfin: pickBoolean(features.zkfin, DEFAULT_CONFIG.features.zkfin),
    },
  }
}

/** 运行时配置（构建时读取 JSON，环境变量可覆盖数据根） */
export const datasourceConfig: DatasourceConfig = normalizeConfig(rawConfig, {
  // 静态访问，确保 Vite 在 dev/build 都能替换 import.meta.env
  frontendBaseUrl: import.meta.env.VITE_DATA_FRONTEND_BASE_URL,
  klineBaseUrl: import.meta.env.VITE_DATA_KLINE_BASE_URL,
  zkfinBaseUrl: import.meta.env.VITE_DATA_ZKFIN_BASE_URL,
  zkfin2027BaseUrl: import.meta.env.VITE_DATA_ZKFIN2027_BASE_URL,
  zkfinSource: import.meta.env.VITE_ZKFIN_SOURCE,
  refreshIntervalMs: Number(import.meta.env.VITE_REFRESH_INTERVAL_MS),
})
