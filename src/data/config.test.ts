import { describe, it, expect } from 'vitest'
import { DEFAULT_CONFIG, normalizeConfig } from '@/data/config'

describe('data/config', () => {
  it('returns defaults for an empty config', () => {
    expect(normalizeConfig({})).toEqual(DEFAULT_CONFIG)
  })

  it('merges partial user config with defaults', () => {
    const config = normalizeConfig({
      data: { frontendBaseUrl: 'https://cdn.example.com/frontend-data' },
      kline: { defaultTimeframe: '1h' },
      paths: { overrides: { livePositions: 'positions.csv' } },
    })

    expect(config.data.frontendBaseUrl).toBe('https://cdn.example.com/frontend-data')
    expect(config.data.klineBaseUrl).toBe(DEFAULT_CONFIG.data.klineBaseUrl)
    expect(config.kline.defaultTimeframe).toBe('1h')
    expect(config.kline.cacheEntries).toBe(DEFAULT_CONFIG.kline.cacheEntries)
    expect(config.paths.overrides.livePositions).toBe('positions.csv')
    expect(config.paths.catalog).toBe(DEFAULT_CONFIG.paths.catalog)
  })

  it('lets env variables override base urls', () => {
    const config = normalizeConfig(
      { data: { frontendBaseUrl: '/frontend-data', klineBaseUrl: '/kline-data' } },
      {
        frontendBaseUrl: 'https://data.example.com/frontend-data',
        klineBaseUrl: 'https://data.example.com/kline-data',
      },
    )

    expect(config.data.frontendBaseUrl).toBe('https://data.example.com/frontend-data')
    expect(config.data.klineBaseUrl).toBe('https://data.example.com/kline-data')
  })

  it('ignores invalid numeric options and falls back to defaults', () => {
    const config = normalizeConfig({
      kline: { cacheEntries: -3, maxWarmupDays: 'not-a-number' },
    })

    expect(config.kline.cacheEntries).toBe(DEFAULT_CONFIG.kline.cacheEntries)
    expect(config.kline.maxWarmupDays).toBe(DEFAULT_CONFIG.kline.maxWarmupDays)
  })

  it('ignores non-object config values', () => {
    expect(normalizeConfig(null)).toEqual(DEFAULT_CONFIG)
    expect(normalizeConfig('nope')).toEqual(DEFAULT_CONFIG)
  })

  it('按 workspace 派生三域地址，显式域优先', () => {
    const config = normalizeConfig({
      data: {
        workspaceBaseUrl: '/zkfin-workspace/',
        zkfinBaseUrl: '/custom-zkfin',
      },
    })

    expect(config.data.workspaceBaseUrl).toBe('/zkfin-workspace')
    expect(config.data.frontendBaseUrl).toBe('/zkfin-workspace/frontend-data')
    expect(config.data.klineBaseUrl).toBe('/zkfin-workspace/kline-data')
    expect(config.data.zkfinBaseUrl).toBe('/custom-zkfin')
  })

  it('workspace 显式为空时回退各域根路径', () => {
    const config = normalizeConfig({ data: { workspaceBaseUrl: '' } })
    expect(config.data.frontendBaseUrl).toBe('/frontend-data')
    expect(config.data.klineBaseUrl).toBe('/kline-data')
    expect(config.data.zkfinBaseUrl).toBe('/zkfin-data')
  })

  it('zkfin 真实源 legacy-markdown 为默认，normalized 需显式选择', () => {
    expect(normalizeConfig({}).data.zkfinSource).toBe('legacy-markdown')
    expect(normalizeConfig({ data: { zkfinSource: 'normalized' } }).data.zkfinSource)
      .toBe('normalized')
    expect(normalizeConfig({ data: { zkfinSource: 'bad' } }).data.zkfinSource)
      .toBe('legacy-markdown')
    expect(normalizeConfig({}, { zkfinSource: 'normalized' }).data.zkfinSource)
      .toBe('normalized')
  })

  it('zkfin2027 数据前缀默认 /zkfin2027-data，配置与 env 可覆盖', () => {
    expect(normalizeConfig({}).data.zkfin2027BaseUrl).toBe('/zkfin2027-data')
    expect(normalizeConfig({ data: { zkfin2027BaseUrl: '/custom-2027' } }).data.zkfin2027BaseUrl)
      .toBe('/custom-2027')
    expect(normalizeConfig({}, { zkfin2027BaseUrl: '/env-2027' }).data.zkfin2027BaseUrl)
      .toBe('/env-2027')
  })

  it('刷新默认 30 秒且可关闭，zkfin 默认启用', () => {
    const config = normalizeConfig({ refresh: { intervalMs: 0 } })
    expect(config.refresh.intervalMs).toBe(0)
    expect(config.refresh.enabled).toBe(true)
    expect(config.refresh.probeCacheBust).toBe(true)
    expect(config.features.zkfin).toBe(true)
  })
})
