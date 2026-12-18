<template>
  <div ref="chartContainer" class="technical-chart"></div>
</template>

<script setup lang="ts">
import { ref, onMounted, watch, onBeforeUnmount } from 'vue'
import Plotly from 'plotly.js-dist-min'
import type { Data, Layout, Config } from 'plotly.js-dist-min'
import {
  createIndicators,
  type IndicatorType,
  type IndicatorResult,
  INDICATOR_COLORS,
} from '@/indicators'
import type { KlinePoint } from '@/models/kline'
import { getStrategyMeta, strategyMeta } from '@/api/strategyMeta'
import type { BacktestSignal } from '@/models/backtest'
import type { ChartSignalPoint } from '@/models/detail'

interface Props {
  klineData: KlinePoint[]
  strategy?: string
  symbol?: string
  indicators?: IndicatorType[]
  displayCount?: number
  backplaySignals?: BacktestSignal[]
  /** v2 实盘/回放信号点（带触发原因与对比状态） */
  signals?: ChartSignalPoint[]
  /**
   * `klineData` 开头有多少根属于「指标预热段」——只参与指标计算，不参与显示。
   *
   * 指标都是滚动窗口或递归平滑算法，前若干根必然为 null。父组件在业务区间之前
   * 额外加载这些历史 bar（见 `api/klineWarmup`），使第一根**可见** K线上所有指标
   * 都已有收敛值；若把预热 bar 一并画出来，开头缺失只是往前平移而非修好。
   */
  warmupCount?: number
}

const props = withDefaults(defineProps<Props>(), {
  strategy: '',
  symbol: '',
  indicators: () => ['RSI', 'MACD', 'ATR'] as IndicatorType[],
  displayCount: 100,
  warmupCount: 0,
  signals: () => [] as ChartSignalPoint[],
})

const emit = defineEmits<{
  entryClick: [entry: { position_id: string; position_type: string; entry_price: number; datetime: string }]
  exitClick: [exit: { position_id: string; position_type: string; exit_price: number; datetime: string }]
  barClick: [bar: { datetime: string; open: number; high: number; low: number; close: number; pointNumber: number }]
}>()

const chartContainer = ref<HTMLDivElement>()

onMounted(() => {
  renderChart()
})

// 数组均为不可变替换（父组件每次生成新数组），无需 deep 遍历
watch([() => props.klineData, () => props.strategy, () => props.indicators, () => props.displayCount, () => props.backplaySignals, () => props.signals, () => props.warmupCount], () => {
  renderChart()
})

/** 指标参数来自数据源提供的策略元数据；缺省时各指标使用自身默认参数 */
function getIndicatorParams(strategyDir: string) {
  void strategyMeta.value
  return getStrategyMeta(strategyDir)?.indicator_params ?? {}
}

function renderChart() {
  if (!chartContainer.value || props.klineData.length === 0) return

  // 指标用全量数据计算（含预热段），但只展示业务段。
  // 预热段的作用是让第一根可见 K线上各指标已有收敛值；若把它一起画出来，
  // 图表开头依然会缺一段指标——缺失只是往前平移了。
  const warmupCount = Math.max(0, Math.min(props.warmupCount, props.klineData.length))
  const computeData = props.klineData
  const displayData = warmupCount > 0 ? props.klineData.slice(warmupCount) : props.klineData
  if (displayData.length === 0) return

  const timestamps = displayData.map(d => d.datetime)
  const indicatorParams = getIndicatorParams(props.strategy)
  const indicators = createIndicators(props.indicators, indicatorParams)

  // 将回放信号时间对齐到K线周期
  const alignBackplayTime = (signalTime: string): string => {
    // 从K线数据推断时间周期（比较前两根K线的时间差）
    if (displayData.length < 2) return signalTime

    const t1 = new Date(displayData[0].datetime).getTime()
    const t2 = new Date(displayData[1].datetime).getTime()
    const intervalMs = Math.abs(t2 - t1)

    // 将信号时间对齐到周期起始时间
    const signalTimestamp = new Date(signalTime).getTime()
    const alignedTimestamp = Math.floor(signalTimestamp / intervalMs) * intervalMs

    // 格式化为 "YYYY-MM-DD HH:MM:SS"
    const alignedDate = new Date(alignedTimestamp)
    const year = alignedDate.getFullYear()
    const month = String(alignedDate.getMonth() + 1).padStart(2, '0')
    const day = String(alignedDate.getDate()).padStart(2, '0')
    const hour = String(alignedDate.getHours()).padStart(2, '0')
    const minute = String(alignedDate.getMinutes()).padStart(2, '0')
    const second = '00'

    return `${year}-${month}-${day} ${hour}:${minute}:${second}`
  }

  const traces: Data[] = []

  // Compute indicators first to get values for hover text
  //
  // 用 computeData（含预热段）计算，再按 warmupCount 裁掉预热部分，
  // 使结果数组下标与 displayData / timestamps 对齐——后续 getIndicatorText(index)
  // 与 getTraces 都直接按下标取值，对齐后无需再做偏移换算。
  const indicatorValues: Record<string, IndicatorResult> = {}
  for (const indicator of indicators) {
    const full = indicator.compute(computeData)
    if (warmupCount === 0) {
      indicatorValues[indicator.name] = full
      continue
    }
    const trimmed: IndicatorResult = {}
    for (const [key, values] of Object.entries(full)) {
      // 阈值线等常量数组长度可能与 K线不同，长度一致时才裁剪
      trimmed[key] = values.length === computeData.length ? values.slice(warmupCount) : values
    }
    indicatorValues[indicator.name] = trimmed
  }

  // Build hover text for candlestick (basic info only)
  const candleHoverText = displayData.map((d) => {
    const parts = [
      `时间: ${d.datetime}`,
      `开: ${d.open.toFixed(2)}`,
      `高: ${d.high.toFixed(2)}`,
      `低: ${d.low.toFixed(2)}`,
      `收: ${d.close.toFixed(2)}`,
    ]
    return parts.join('<br>')
  })

  // Candlestick trace
  const candlestick = {
    x: timestamps,
    open: displayData.map(d => d.open),
    high: displayData.map(d => d.high),
    low: displayData.map(d => d.low),
    close: displayData.map(d => d.close),
    type: 'candlestick',
    name: 'K线',
    increasing: { line: { color: INDICATOR_COLORS.bullish } },
    decreasing: { line: { color: INDICATOR_COLORS.bearish } },
    xaxis: 'x',
    yaxis: 'y',
    showlegend: false,
    hovertext: candleHoverText,
    hoverinfo: 'text',
  } as Data
  traces.push(candlestick)

  // Entry/Exit markers with indicator values
  // 展开所有开仓点：重采样后一根K线上可能有多个开仓点
  const entryPoints: Array<{
    position_id: string
    position_type: 'long' | 'short'
    entry_price: number
    datetime: string
    entry_time?: string
    klineIndex: number
  }> = []
  for (let i = 0; i < displayData.length; i++) {
    const d = displayData[i]
    if (d.entries && d.entries.length > 0) {
      // 使用 entries 数组（重采样后一根K线可能有多个开仓点）
      for (const entry of d.entries) {
        entryPoints.push({
          position_id: entry.position_id,
          position_type: entry.position_type,
          entry_price: entry.entry_price,
          datetime: d.datetime,
          entry_time: entry.entry_time,
          klineIndex: i,
        })
      }
    } else if (d.is_entry) {
      // 1分钟数据没有 entries 数组，使用单值字段
      entryPoints.push({
        position_id: d.position_id,
        position_type: d.position_type,
        entry_price: d.entry_price,
        datetime: d.datetime,
        entry_time: d.entry_time,
        klineIndex: i,
      })
    }
  }
  // 展开所有平仓点：重采样后一根K线上可能有多个平仓点
  const exitPoints: Array<{
    position_id: string
    position_type: 'long' | 'short'
    exit_price: number
    datetime: string
    exit_time?: string
    klineIndex: number
  }> = []
  for (let i = 0; i < displayData.length; i++) {
    const d = displayData[i]
    if (d.exits && d.exits.length > 0) {
      for (const ex of d.exits) {
        exitPoints.push({
          position_id: ex.position_id,
          position_type: ex.position_type,
          exit_price: ex.exit_price,
          datetime: d.datetime,
          exit_time: ex.exit_time,
          klineIndex: i,
        })
      }
    } else if (d.is_exit) {
      exitPoints.push({
        position_id: d.position_id,
        position_type: d.position_type,
        exit_price: d.close,
        datetime: d.datetime,
        exit_time: d.exit_time,
        klineIndex: i,
      })
    }
  }

  // Helper function to get indicator values at a specific index
  function getIndicatorText(index: number): string {
    const parts: string[] = []
    for (const [indicatorName, result] of Object.entries(indicatorValues)) {
      const valueStrs: string[] = []
      for (const [key, values] of Object.entries(result)) {
        const value = values[index]
        if (value !== null && value !== undefined) {
          // Skip threshold lines
          if (!key.includes('_upper') && !key.includes('_lower') && !key.includes('_threshold')) {
            valueStrs.push(`${key}: ${value.toFixed(2)}`)
          }
        }
      }
      if (valueStrs.length > 0) {
        parts.push(`${indicatorName}: ${valueStrs.join(', ')}`)
      }
    }
    return parts.join('<br>')
  }

  // Entry points (开仓点) - 显示技术指标值
  if (entryPoints.length > 0) {
    const entryTexts = entryPoints.map(ep => {
      const indicatorText = getIndicatorText(ep.klineIndex)
      // 使用 entry_time（精确时间）或 fallback 到 datetime
      const timeDisplay = ep.entry_time || ep.datetime
      const parts = [
        `<b>${ep.position_type === 'long' ? '做多开仓' : '做空开仓'}</b>`,
        `价格: ${ep.entry_price.toFixed(2)}`,
        `时间: ${timeDisplay}`,
      ]
      if (indicatorText) {
        parts.push('--- 技术指标 ---')
        parts.push(indicatorText)
      }
      return parts.join('<br>')
    })

    traces.push({
      x: entryPoints.map(ep => ep.datetime),
      y: entryPoints.map(ep => ep.entry_price),
      type: 'scatter',
      mode: 'markers+text',
      name: '开仓点',
      marker: {
        symbol: 'circle',
        size: 14,
        color: entryPoints.map(ep => ep.position_type === 'long' ? '#22c55e' : '#ef4444'),
        line: { width: 2, color: 'white' },
      },
      text: entryPoints.map(ep => ep.position_type === 'long' ? 'B' : 'S'),
      textposition: 'top center',
      textfont: {
        size: 14,
        color: entryPoints.map(ep => ep.position_type === 'long' ? '#22c55e' : '#ef4444'),
        family: 'Arial Black',
      },
      hovertext: entryTexts,
      hoverinfo: 'text',
      xaxis: 'x',
      yaxis: 'y',
    } as Data)
  }

  // Exit points (平仓点) - 显示技术指标值
  if (exitPoints.length > 0) {
    const exitTexts = exitPoints.map(ep => {
      const indicatorText = getIndicatorText(ep.klineIndex)
      // 使用 exit_time（精确时间）或 fallback 到 datetime
      const timeDisplay = ep.exit_time || ep.datetime
      const parts = [
        `<b>平仓</b>`,
        `价格: ${ep.exit_price.toFixed(2)}`,
        `时间: ${timeDisplay}`,
      ]
      if (indicatorText) {
        parts.push('--- 技术指标 ---')
        parts.push(indicatorText)
      }
      return parts.join('<br>')
    })

    traces.push({
      x: exitPoints.map(ep => ep.datetime),
      y: exitPoints.map(ep => ep.exit_price),
      type: 'scatter',
      mode: 'markers',
      name: '平仓点',
      marker: {
        symbol: 'x',
        size: 12,
        color: '#f59e0b',
        line: { width: 2, color: 'white' },
      },
      hovertext: exitTexts,
      hoverinfo: 'text',
      xaxis: 'x',
      yaxis: 'y',
    } as Data)
  }

  // Backplay signals (回放信号) - 使用不同的标记样式区分实盘
  if (props.backplaySignals && props.backplaySignals.length > 0) {
    const backplayEntries = props.backplaySignals.filter(s => s.action === 'open')
    const backplayExits = props.backplaySignals.filter(s => s.action === 'close')

    // 回放开仓点 - 使用菱形标记
    if (backplayEntries.length > 0) {
      traces.push({
        x: backplayEntries.map(s => alignBackplayTime(s.datetime)),
        y: backplayEntries.map(s => s.price),
        type: 'scatter',
        mode: 'markers+text',
        name: '回放开仓',
        marker: {
          symbol: 'diamond',
          size: 12,
          color: backplayEntries.map(s => s.position_type === 'long' ? '#3b82f6' : '#f97316'),
          line: { width: 2, color: 'white' },
        },
        text: backplayEntries.map(s => s.position_type === 'long' ? 'B' : 'S'),
        textposition: 'bottom center',
        textfont: {
          size: 12,
          color: backplayEntries.map(s => s.position_type === 'long' ? '#3b82f6' : '#f97316'),
          family: 'Arial Black',
        },
        hovertext: backplayEntries.map(s =>
          `<b>回放${s.position_type === 'long' ? '做多' : '做空'}开仓</b><br>价格: ${s.price.toFixed(2)}<br>时间: ${s.datetime}`
        ),
        hoverinfo: 'text',
        xaxis: 'x',
        yaxis: 'y',
      } as Data)
    }

    // 回放平仓点 - 使用正方形标记
    if (backplayExits.length > 0) {
      traces.push({
        x: backplayExits.map(s => alignBackplayTime(s.datetime)),
        y: backplayExits.map(s => s.price),
        type: 'scatter',
        mode: 'markers',
        name: '回放平仓',
        marker: {
          symbol: 'square',
          size: 10,
          color: '#9333ea',
          line: { width: 2, color: 'white' },
        },
        hovertext: backplayExits.map(s =>
          `<b>回放平仓</b><br>价格: ${s.price.toFixed(2)}<br>时间: ${s.datetime}`
        ),
        hoverinfo: 'text',
        xaxis: 'x',
        yaxis: 'y',
      } as Data)
    }
  }

  // v2 signal markers: reason + comparison status, x aligned to the containing bar
  const signalByCurve = new Map<number, Array<{ signal: ChartSignalPoint; index: number }>>()
  if (props.signals.length > 0) {
    const alignIndex = (time: string): number => {
      const iso = time.includes('T') ? time : time.replace(' ', 'T') + 'Z'
      const epoch = Math.floor(Date.parse(iso) / 1000)
      if (!Number.isFinite(epoch)) return -1
      let lo = 0
      let hi = displayData.length - 1
      let answer = -1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (displayData[mid].timestamp <= epoch) {
          answer = mid
          lo = mid + 1
        } else {
          hi = mid - 1
        }
      }
      return answer
    }

    const groups = new Map<
      string,
      {
        source: ChartSignalPoint['source']
        action: ChartSignalPoint['action']
        items: Array<{ signal: ChartSignalPoint; index: number }>
      }
    >()
    for (const signal of props.signals) {
      const index = alignIndex(signal.time)
      if (index < 0) continue
      const key = `${signal.source}|${signal.action}`
      let group = groups.get(key)
      if (!group) {
        group = { source: signal.source, action: signal.action, items: [] }
        groups.set(key, group)
      }
      group.items.push({ signal, index })
    }

    for (const group of groups.values()) {
      const isLive = group.source === 'live'
      const isOpen = group.action === 'open'
      const name = `${isLive ? '实盘' : '回放'}${isOpen ? '开仓' : '平仓'}`
      const trace = {
        x: group.items.map(({ index }) => displayData[index].datetime),
        y: group.items.map(({ signal }) => signal.price),
        type: 'scatter',
        mode: 'markers',
        name,
        marker: {
          symbol: group.items.map(() =>
            isOpen ? (isLive ? 'circle' : 'diamond') : (isLive ? 'x' : 'square'),
          ),
          size: isOpen ? 11 : 9,
          color: group.items.map(({ signal }) =>
            isOpen
              ? signal.direction === 'long'
                ? (isLive ? '#22c55e' : '#3b82f6')
                : (isLive ? '#ef4444' : '#f97316')
              : (isLive ? '#f59e0b' : '#9333ea'),
          ),
          line: { width: 1, color: 'white' },
        },
        hovertext: group.items.map(({ signal, index }) => {
          const parts = [
            `<b>${isLive ? '实盘' : '回放'} ${signal.direction === 'long' ? '做多' : '做空'}${isOpen ? '开仓' : '平仓'}</b>`,
            `价格: ${signal.price.toFixed(2)}`,
            `时间: ${signal.time}`,
          ]
          if (signal.reason) parts.push(`原因: ${signal.reason}`)
          if (signal.status) parts.push(`对比: ${signal.status}`)
          const indicatorText = getIndicatorText(index)
          if (indicatorText) {
            parts.push('--- 技术指标 ---')
            parts.push(indicatorText)
          }
          return parts.join('<br>')
        }),
        hoverinfo: 'text',
        xaxis: 'x',
        yaxis: 'y',
      } as Data
      traces.push(trace)
      signalByCurve.set(traces.length - 1, group.items)
    }
  }

  // Collect subplot configs
  const subplotConfigs: { name: string; yaxis: string; range?: [number, number] }[] = []
  let subplotIndex = 2

  // Add indicator traces (already computed above)
  for (const indicator of indicators) {
    const result = indicatorValues[indicator.name]
    const indicatorTraces = indicator.getTraces(result, timestamps, INDICATOR_COLORS)

    if (indicator.subplot) {
      const yaxisName = `y${subplotIndex}`
      subplotConfigs.push({
        name: indicator.name,
        yaxis: yaxisName,
        range: indicator.getYAxisConfig?.()?.range,
      })
      subplotIndex++

      for (const trace of indicatorTraces) {
        traces.push({
          ...trace,
          yaxis: yaxisName,
        } as Data)
      }
    } else {
      for (const trace of indicatorTraces) {
        traces.push(trace as Data)
      }
    }
  }

  // Build layout - 手动 domain 布局，确保交互可用

  const numSubplots = subplotConfigs.length
  const gap = 0.02
  const timeLabelSpace = 0.08 // 为底部时间标签预留空间

  // 布局比例：主图 50%，时间标签空间 8%，子图平分剩余 42%
  const mainChartHeight = 0.50
  const subplotHeight = numSubplots > 0 ? (1 - mainChartHeight - timeLabelSpace - gap * numSubplots) / numSubplots : 0

  // 找到第一个开仓点的位置：有仓位时以开仓点为中心，无仓位时显示最新 N 根
  const firstEntryIndex = displayData.findIndex(d => d.is_entry)
  let startIdx: number
  if (firstEntryIndex >= 0) {
    startIdx = Math.max(0, firstEntryIndex - Math.floor(props.displayCount / 2))
  } else {
    startIdx = Math.max(0, timestamps.length - props.displayCount)
  }
  const endIdx = Math.min(startIdx + props.displayCount - 1, timestamps.length - 1)

  const layout: Partial<Layout> = {
    title: {
      text: props.strategy && props.symbol
        ? `${props.strategy} - ${props.symbol}`
        : props.strategy || props.symbol || '技术指标图表',
      font: { size: 16 },
    },
    // 主图的 x 轴配置 - 不显示时间标签
    xaxis: {
      domain: [0, 1],
      rangeslider: { visible: false },
      type: 'category',
      tickangle: -45,
      tickfont: { size: 9 },
      nticks: 8,
      showticklabels: false, // 主图不显示时间标签
      // 设置初始显示范围：以第一个开仓点为中心
      range: [startIdx, endIdx],
    },
    yaxis: {
      domain: [1 - mainChartHeight, 1],
      title: '价格',
      titlefont: { size: 12 },
    },
    height: 900,
    margin: { l: 60, r: 40, b: 60, t: 50, pad: 4 },
    showlegend: true,
    legend: { orientation: 'h', y: 1.02, font: { size: 10 } },
    dragmode: 'pan',
    hovermode: 'x unified',
  }

  // Add subplot y-axes - 从底部向上排列
  let currentBottom = 0
  for (let i = 0; i < subplotConfigs.length; i++) {
    const config = subplotConfigs[i]
    const yaxisKey = `yaxis${i + 2}`
    const xaxisKey = `xaxis${i + 2}`
    const top = currentBottom + subplotHeight
    const isLastSubplot = i === numSubplots - 1

    ;(layout as Record<string, unknown>)[yaxisKey] = {
      domain: [currentBottom, top],
      title: { text: config.name, font: { size: 11 } },
      range: config.range,
      tickfont: { size: 9 },
    }

    // 只有最底部的子图显示时间标签
    ;(layout as Record<string, unknown>)[xaxisKey] = {
      domain: [0, 1],
      type: 'category',
      tickangle: -45,
      tickfont: { size: 9 },
      nticks: 8,
      showticklabels: isLastSubplot, // 只有最底部子图显示时间标签
      matches: 'x', // 所有 x 轴同步
    }

    currentBottom = top + gap
  }

  const config: Partial<Config> = {
    responsive: true,
    displayModeBar: true,
    scrollZoom: true,
    doubleClick: 'reset',
    displaylogo: false,
    modeBarButtonsToRemove: ['lasso2d', 'select2d'],
  }

  Plotly.newPlot(chartContainer.value, traces, layout, config)

  // 添加点击事件监听
  if (chartContainer.value) {
    const plotElement = chartContainer.value as HTMLDivElement & {
      on(event: 'plotly_click', handler: (eventData: {
        points: Array<{ curveNumber: number; pointNumber: number; x: string; y: number }>
      }) => void): void
    }
    plotElement.on('plotly_click', (eventData) => {
      if (!eventData.points || eventData.points.length === 0) return

      // curveNumber 对应 traces 数组中的索引：
      // 0 = candlestick, 1 = 开仓点, 2 = 平仓点（可能不存在）
      // 叠加指标（SMA/Envelope 等 subplot=false）的折线绘制在主图最上层，点击开/平仓
      // 标记时 eventData.points[0] 可能命中叠加折线而非标记，因此需遍历所有命中的点。
      const entryCurveIndex = 1
      const exitCurveIndex = entryPoints.length > 0 ? 2 : 1

      for (const point of eventData.points) {
        const signalItems = signalByCurve.get(point.curveNumber)
        if (signalItems) {
          const item = signalItems[point.pointNumber]
          const bar = item ? displayData[item.index] : undefined
          if (bar) {
            emit('barClick', {
              datetime: bar.datetime,
              open: bar.open,
              high: bar.high,
              low: bar.low,
              close: bar.close,
              pointNumber: item!.index,
            })
            return
          }
        }
        if (point.curveNumber === entryCurveIndex && entryPoints.length > 0) {
          // 点击开仓点
          const entryPoint = entryPoints[point.pointNumber]
          if (entryPoint) {
            emit('entryClick', {
              position_id: entryPoint.position_id,
              position_type: entryPoint.position_type,
              entry_price: entryPoint.entry_price,
              datetime: entryPoint.entry_time || entryPoint.datetime
            })
            return
          }
        } else if (point.curveNumber === exitCurveIndex && exitPoints.length > 0) {
          // 点击平仓点
          const exitPoint = exitPoints[point.pointNumber]
          if (exitPoint) {
            emit('exitClick', {
              position_id: exitPoint.position_id,
              position_type: exitPoint.position_type,
              exit_price: exitPoint.exit_price,
              datetime: exitPoint.exit_time || exitPoint.datetime
            })
            return
          }
        }
      }

      // 点击蜡烛图本体（curveNumber 0）：触发 barClick，展示 ROI/价格趋势图
      const candlePoint = eventData.points.find(p => p.curveNumber === 0)
      if (candlePoint) {
        const bar = displayData[candlePoint.pointNumber]
        if (bar) {
          emit('barClick', {
            datetime: bar.datetime,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            pointNumber: candlePoint.pointNumber,
          })
        }
      }
    })
  }
}

onBeforeUnmount(() => {
  if (chartContainer.value) {
    Plotly.purge(chartContainer.value)
  }
})
</script>

<style scoped>
.technical-chart {
  width: 100%;
  min-height: 900px;
}
</style>
