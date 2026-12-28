<script setup lang="ts">
import { computed, ref } from 'vue'
import type { EChartsOption } from 'echarts'
import EChartPanel from '@/components/charts/EChartPanel.vue'
import { escapeHtml, formatDecimalText, formatMoneyNumber, formatSharePercent } from '@/utils/zkfin2027View'
import type { TokenChartSlice } from '@/utils/zkfin2027View'

export interface DonutOtherDetail {
  key: string
  label: string
  valueText: string
  shareText: string
}

const props = withDefaults(defineProps<{
  slices: TokenChartSlice[]
  centerLabel: string
  centerValue: string
  legendTitle?: string
  legendNote?: string
  valueLabel?: string
  emptyText?: string
  height?: string
  compact?: boolean
  hideCenter?: boolean
  otherDetails?: DonutOtherDetail[]
}>(), {
  legendTitle: '价值分布',
  legendNote: 'Top 8 与「其他」',
  valueLabel: '价值 U',
  emptyText: '暂无可视化数据',
  height: '240px',
  compact: false,
  hideCenter: false,
  otherDetails: () => [],
})

const showOther = ref(false)
const hasOtherDetails = computed(() => (
  props.otherDetails.length > 0 && props.slices.some((slice) => slice.name === '其他')
))

function isOtherSlice(slice: TokenChartSlice): boolean {
  return slice.name === '其他' && hasOtherDetails.value
}

const chartOption = computed<EChartsOption>(() => ({
  color: props.slices.map((slice) => slice.color),
  tooltip: {
    trigger: 'item',
    confine: true,
    backgroundColor: 'rgba(15, 34, 61, 0.94)',
    borderWidth: 0,
    textStyle: { color: '#f8fafc', fontSize: 12 },
    formatter: (params: unknown) => {
      const index = typeof params === 'object' && params !== null
        ? (params as { dataIndex?: number }).dataIndex
        : undefined
      const slice = typeof index === 'number' ? props.slices[index] : undefined
      if (!slice) return ''
      const qtyLine = slice.quantity !== null && slice.quantity !== undefined
        ? `<br/>数量：${escapeHtml(formatDecimalText(slice.quantity))}`
        : ''
      return `${escapeHtml(slice.fullName)}<br/>${props.valueLabel}：${formatMoneyNumber(slice.value)}${qtyLine}<br/>占比：${formatSharePercent(slice.share)}`
    },
  },
  series: [{
    type: 'pie',
    radius: ['58%', '82%'],
    center: ['50%', '50%'],
    startAngle: 90,
    avoidLabelOverlap: false,
    itemStyle: { borderColor: '#ffffff', borderWidth: 2, borderRadius: 4 },
    label: { show: false },
    labelLine: { show: false },
    emphasis: {
      scale: true,
      scaleSize: 4,
      itemStyle: { shadowBlur: 14, shadowColor: 'rgba(15, 34, 61, 0.18)' },
    },
    data: props.slices.map((slice) => ({ name: slice.name, value: slice.value })),
  }],
}))
</script>

<template>
  <div class="composition-visual donut-share" :class="{ 'donut-share--compact': compact }">
    <div class="chart-wrap">
      <template v-if="slices.length > 0">
        <EChartPanel :option="chartOption" :height="height" />
        <div v-if="!hideCenter" class="chart-center" aria-hidden="true">
          <span>{{ centerLabel }}</span>
          <strong>{{ centerValue }}</strong>
        </div>
      </template>
      <p v-else class="muted">{{ emptyText }}</p>
    </div>
    <div class="chart-side">
      <div v-if="slices.length > 0" class="legend-head">
        <span>{{ legendTitle }}</span>
        <span class="legend-head-note">{{ legendNote }}</span>
      </div>
      <ul v-if="slices.length > 0" class="legend-list">
        <li
          v-for="slice in slices"
          :key="slice.key"
          class="legend-item"
          :title="`${slice.fullName}，${valueLabel} ${formatMoneyNumber(slice.value)}${slice.quantity !== null && slice.quantity !== undefined ? `，数量 ${formatDecimalText(slice.quantity)}` : ''}，占比 ${formatSharePercent(slice.share)}`"
        >
          <span class="legend-swatch" :style="{ backgroundColor: slice.color }"></span>
          <span class="legend-name">{{ slice.name }}</span>
          <span class="legend-value">{{ formatMoneyNumber(slice.value) }}</span>
          <span v-if="slice.quantity !== null && slice.quantity !== undefined" class="legend-qty">数量 {{ formatDecimalText(slice.quantity) }}</span>
          <span class="legend-share">
            {{ formatSharePercent(slice.share) }}
            <button
              v-if="isOtherSlice(slice)"
              type="button"
              class="other-toggle-btn"
              :aria-expanded="showOther ? 'true' : 'false'"
              :aria-label="showOther ? '收起其他账号' : '展开其他账号'"
              @click="showOther = !showOther"
            >
              {{ showOther ? '收起' : '展开' }}
            </button>
          </span>
        </li>
      </ul>
      <ul v-if="hasOtherDetails && showOther" class="legend-other-list" aria-label="其他账号明细">
        <li v-for="item in otherDetails" :key="item.key">
          <span class="legend-other-name" :title="item.label">{{ item.label }}</span>
          <span class="legend-other-value">{{ item.valueText }}</span>
          <span class="legend-other-share">{{ item.shareText }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped lang="scss">
.composition-visual {
  display: grid;
  grid-template-columns: minmax(200px, 240px) minmax(0, 1fr);
  gap: 24px;
  align-items: center;
  padding: 6px 4px 20px;
  margin-bottom: 14px;
  border-bottom: 1px solid #eef2f7;
}

.chart-wrap {
  position: relative;
  min-width: 0;
}

.chart-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  pointer-events: none;
  text-align: center;

  span {
    color: #64748b;
    font-size: 11px;
  }

  strong {
    color: #0f172a;
    font-size: 14px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    max-width: 96px;
    overflow-wrap: anywhere;
    line-height: 1.2;
  }
}

.chart-side {
  min-width: 0;
}

.legend-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
  color: #334155;
  font-size: 13px;
  font-weight: 600;
}

.legend-head-note {
  color: #94a3b8;
  font-size: 11px;
  font-weight: 400;
}

.legend-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 10px;
}

.legend-item {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr) auto;
  grid-template-areas:
    "swatch name share"
    "swatch value share"
    "swatch qty share";
  align-items: center;
  column-gap: 8px;
  row-gap: 1px;
  padding: 7px 10px;
  border: 1px solid #eef2f7;
  border-radius: 9px;
  background: #fbfdff;
  font-size: 12px;
  color: #334155;
  min-width: 0;

  &:hover {
    background: #f4f8ff;
    border-color: #dbe6f4;
  }
}

.legend-swatch {
  grid-area: swatch;
  width: 10px;
  height: 10px;
  border-radius: 3px;
}

.legend-name {
  grid-area: name;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

.legend-value {
  grid-area: value;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.legend-qty {
  grid-area: qty;
  color: #64748b;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.legend-share {
  grid-area: share;
  align-self: center;
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  color: #64748b;
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.other-toggle-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: #2563eb;
  font-size: 11px;
  line-height: 1.2;
  text-decoration: underline;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
    border-radius: 4px;
  }
}

.legend-other-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 8px 10px;
  display: grid;
  gap: 4px;
  border: 1px solid #dbe6f4;
  border-radius: 9px;
  background: #f8fbff;

  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 56px;
    align-items: center;
    gap: 8px;
    font-size: 12px;
  }
}

.legend-other-name {
  color: #334155;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.legend-other-value {
  color: #0f172a;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.legend-other-share {
  color: #64748b;
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.muted {
  color: #94a3b8;
  font-size: 12px;
  text-align: center;
  padding: 24px 0;
}

.donut-share--compact {
  grid-template-columns: minmax(150px, 180px) minmax(0, 1fr);
  gap: 14px;
  padding: 12px 0 2px;
  margin-bottom: 0;
  border-bottom: 0;

  .chart-center strong {
    font-size: 12px;
    max-width: 78px;
  }

  .legend-list {
    gap: 6px 8px;
  }

  .legend-item {
    padding: 6px 8px;
  }
}

@media (max-width: 1080px) {
  .composition-visual {
    grid-template-columns: minmax(200px, 230px) minmax(0, 1fr);
    gap: 18px;
  }

  .donut-share--compact {
    grid-template-columns: minmax(140px, 168px) minmax(0, 1fr);
    gap: 12px;
  }
}

@media (max-width: 760px) {
  .composition-visual {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .legend-list {
    grid-template-columns: 1fr;
  }

  .legend-item {
    padding: 7px 9px;
  }
}
</style>
