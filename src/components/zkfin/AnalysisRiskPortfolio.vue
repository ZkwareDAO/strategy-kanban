<script setup lang="ts">
import { computed, ref } from 'vue'
import type {
  ZkfinAnalysis,
  ZkfinAnalysisRiskPoint,
  ZkfinDebt,
  ZkfinPortfolio,
  ZkfinRiskWarning,
  ZkfinBundleBlock,
} from '@/models/zkfin'
import {
  aggregatePortfolios,
  type PortfolioGroup,
} from '@/services/zkfinDashboard'
import { formatAmount, formatPct, formatSignedAmount, trendClass } from '@/utils/numberFormat'
import LineBreakText from '@/components/common/LineBreakText.vue'

const props = defineProps<{
  analysis: ZkfinAnalysis | null
  risks: ZkfinRiskWarning[]
  portfolios: ZkfinPortfolio[]
  previousPortfolios: ZkfinPortfolio[]
  debts: ZkfinDebt[]
  errors?: Partial<Record<ZkfinBundleBlock, string>>
}>()

defineEmits<{ retry: [] }>()

const portfolioQuery = ref('')
const parentFilter = ref('')
const onlyMovers = ref(false)
const debtQuery = ref('')
const debtCurrency = ref('')

const portfolioGroups = computed(() => aggregatePortfolios(props.portfolios, props.previousPortfolios))
const parentOptions = computed(() =>
  [...new Set(portfolioGroups.value.map((item) => item.parentPortfolio).filter(Boolean))].sort(),
)
const filteredPortfolios = computed(() => {
  const query = portfolioQuery.value.trim().toLowerCase()
  return portfolioGroups.value.filter((item) => {
    if (parentFilter.value && item.parentPortfolio !== parentFilter.value) return false
    if (onlyMovers.value && Math.abs(item.changePct ?? 0) < 0.01) return false
    if (!query) return true
    return `${item.portfolio} ${item.parentPortfolio}`.toLowerCase().includes(query)
  })
})

const debtCurrencies = computed(() =>
  [...new Set(props.debts.map((item) => item.currency).filter(Boolean))].sort(),
)
const filteredDebts = computed(() => {
  const query = debtQuery.value.trim().toLowerCase()
  return props.debts.filter((item) => {
    if (debtCurrency.value && item.currency !== debtCurrency.value) return false
    if (!query) return true
    return `${item.name} ${item.chName} ${item.columnName} ${item.portfolio}`.toLowerCase().includes(query)
  })
})
const debtTotals = computed(() => {
  const totals = new Map<string, number>()
  for (const debt of filteredDebts.value) {
    if (debt.amount === null) continue
    totals.set(debt.currency || '未标注', (totals.get(debt.currency || '未标注') ?? 0) + debt.amount)
  }
  return [...totals.entries()]
})

const riskGroups = computed(() => {
  const groups = new Map<string, ZkfinRiskWarning[]>()
  for (const risk of props.risks) {
    const category = risk.category || 'other'
    if (!groups.has(category)) groups.set(category, [])
    groups.get(category)!.push(risk)
  }
  return [...groups.entries()]
})

const analysisRiskGroups = computed(() => {
  const groups = new Map<string, ZkfinAnalysisRiskPoint[]>()
  for (const point of props.analysis?.riskPoints ?? []) {
    if (!groups.has(point.type)) groups.set(point.type, [])
    groups.get(point.type)!.push(point)
  }
  return [...groups.entries()]
})

const totalRows = computed(() => [
  { key: 'totalAssets', label: '总资产' },
  { key: 'netAssets', label: '净资产' },
  { key: 'totalDebts', label: '总负债' },
] as const)

function rawNumber(record: Record<string, unknown> | null, key: string): number | null {
  if (!record) return null
  const raw = record[key]
  // null / 空字符串 / 纯空白不是 0；缺失必须显示 —。
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'string' && raw.trim() === '') return null
  const value = Number(typeof raw === 'string' ? raw.trim() : raw)
  return Number.isFinite(value) ? value : null
}

function rawText(record: Record<string, unknown> | null, key: string): string {
  if (!record || typeof record[key] !== 'string') return ''
  return record[key] as string
}

function itemText(item: Record<string, unknown>, key: string): string {
  const value = item[key]
  return value === null || value === undefined || value === '' ? '—' : String(value)
}

function portfolioChange(item: PortfolioGroup): string {
  if (item.change === null) return '—'
  return `${formatSignedAmount(item.change)} / ${formatPct(item.changePct, true)}`
}
</script>

<template>
  <div class="analysis-tab">
    <section id="analysis" class="panel anchor-section">
      <div class="panel-heading">
        <div>
          <h2>当日资产对比分析</h2>
          <span v-if="analysis?.generatedAt">{{ analysis.generatedAt }}</span>
        </div>
        <span v-if="analysis" class="status-tag" :class="{ warning: !analysis.detailTriggered }">
          {{ analysis.detailTriggered ? '已触发详细分析' : `仅总结 · 阈值 ${formatAmount(analysis.detailThreshold)} U` }}
        </span>
      </div>

      <div v-if="errors?.analysis" class="block-error" role="alert">
        <span>{{ errors.analysis }}</span>
        <button type="button" @click="$emit('retry')">重试</button>
      </div>
      <template v-else-if="analysis">
        <p v-if="analysis.summary.text" class="analysis-summary"><LineBreakText :text="analysis.summary.text" /></p>
        <div class="attribution-grid">
          <div><span>净资产较昨日</span><strong :class="trendClass(analysis.summary.netAssetsChange)">{{ formatSignedAmount(analysis.summary.netAssetsChange) }}</strong></div>
          <div><span>Chaser 变动</span><strong :class="trendClass(analysis.summary.chaserChange)">{{ formatSignedAmount(analysis.summary.chaserChange) }}</strong></div>
          <div><span>期权变动</span><strong :class="trendClass(analysis.summary.optionsChange)">{{ formatSignedAmount(analysis.summary.optionsChange) }}</strong></div>
          <div><span>负债变动</span><strong :class="trendClass(analysis.summary.debtsChange)">{{ formatSignedAmount(analysis.summary.debtsChange) }}</strong></div>
        </div>

        <div class="table-wrap">
          <table>
            <thead><tr><th>指标</th><th>昨日</th><th>今日</th><th>变动额</th><th>变动幅度</th></tr></thead>
            <tbody>
              <tr v-for="row in totalRows" :key="row.key">
                <td>{{ row.label }}</td>
                <td>{{ formatAmount(analysis.totals[row.key]?.prev) }}</td>
                <td>{{ formatAmount(analysis.totals[row.key]?.curr) }}</td>
                <td :class="trendClass(analysis.totals[row.key]?.change)">{{ formatSignedAmount(analysis.totals[row.key]?.change) }}</td>
                <td :class="trendClass(analysis.totals[row.key]?.change)">{{ formatPct(analysis.totals[row.key]?.changePct, true) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="derivatives-grid">
          <article v-if="analysis.chaser">
            <h3>Chaser</h3>
            <dl>
              <div><dt>市值变动</dt><dd>{{ formatSignedAmount(rawNumber(analysis.chaser, 'market_value_change')) }} U</dd></div>
              <div><dt>市值变动幅度</dt><dd>{{ formatPct(rawNumber(analysis.chaser, 'market_value_change_pct'), true) }}</dd></div>
              <div><dt>累计 PNL</dt><dd>{{ formatAmount(rawNumber(analysis.chaser, 'cum_pnl')) }} U</dd></div>
              <div><dt>本金</dt><dd>{{ formatAmount(rawNumber(analysis.chaser, 'principal')) }} U</dd></div>
            </dl>
            <p v-if="rawText(analysis.chaser, 'drawdown_note')" class="warning-copy">
              <LineBreakText :text="rawText(analysis.chaser, 'drawdown_note')" />
            </p>
          </article>
          <article v-if="analysis.options">
            <h3>期权</h3>
            <dl>
              <div><dt>总市值变动</dt><dd>{{ formatSignedAmount(rawNumber(analysis.options, 'market_value_change')) }} U</dd></div>
              <div><dt>总市值变动幅度</dt><dd>{{ formatPct(rawNumber(analysis.options, 'total_mv_change_pct'), true) }}</dd></div>
            </dl>
            <div v-if="analysis.options.items" class="table-wrap">
              <table>
                <thead><tr><th>分项</th><th>变动额</th><th>变动幅度</th></tr></thead>
                <tbody>
                  <tr v-for="item in (analysis.options.items as Record<string, unknown>[])" :key="String(item.name)">
                    <td>{{ itemText(item, 'name') }}</td>
                    <td>{{ formatSignedAmount(rawNumber(item, 'mv_change')) }}</td>
                    <td>{{ formatPct(rawNumber(item, 'mv_change_pct'), true) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>
        </div>

        <div v-if="analysisRiskGroups.length" class="analysis-risk-list">
          <h3>主要风险点</h3>
          <div v-for="[type, points] in analysisRiskGroups" :key="type" class="risk-group">
            <h4>{{ type }}</h4>
            <template v-for="(point, index) in points" :key="`${type}-${index}`">
              <p v-if="point.text || point.content"><LineBreakText :text="point.text || point.content" /></p>
              <p v-else-if="point.type === 'price_alert'">
                {{ point.asset }} · {{ point.action }} · 当前价 {{ point.price ?? '—' }} · 价格差 {{ point.priceDiff ?? '—' }}
              </p>
              <div v-if="point.items?.length" class="table-wrap">
                <table>
                  <thead><tr><th>名称</th><th>市值</th><th>市值变动</th><th>变动幅度</th><th>PNL%</th></tr></thead>
                  <tbody>
                    <tr v-for="(item, itemIndex) in point.items" :key="itemIndex">
                      <td>{{ itemText(item, 'name') }}</td>
                      <td>{{ itemText(item, 'market_value') }}</td>
                      <td>{{ itemText(item, 'mv_change') }}</td>
                      <td>{{ formatPct(rawNumber(item, 'mv_change_pct'), true) }}</td>
                      <td>{{ formatPct(rawNumber(item, 'pnl_pct'), true) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </div>
        </div>
      </template>
      <div v-else class="missing-analysis">
        <strong>当日分析报告未产出</strong>
        <p>以下风险提示与组合、负债数据不受影响；系统不会从 Markdown 报告中抽取数值。</p>
      </div>
    </section>

    <section id="risk" class="panel anchor-section">
      <div class="panel-heading">
        <h2>风险提示</h2>
        <span :class="{ 'risk-count': risks.length }">{{ risks.length }} 条</span>
      </div>
      <div v-if="errors?.risks" class="block-error" role="alert">
        <span>{{ errors.risks }}</span>
        <button type="button" @click="$emit('retry')">重试</button>
      </div>
      <div v-else-if="riskGroups.length" class="risk-groups">
        <details v-for="[category, items] in riskGroups" :key="category" class="risk-category" open>
          <summary>{{ category }} <span>{{ items.length }}</span></summary>
          <details v-for="risk in items" :key="risk.id || risk.content" class="risk-item">
            <summary>
              <span v-if="risk.level" class="risk-level" :class="risk.level">{{ risk.level }}</span>
              <LineBreakText :text="risk.content || risk.id" />
            </summary>
            <p v-if="risk.rawMarkdown && risk.rawMarkdown !== risk.content" class="risk-raw"><LineBreakText :text="risk.rawMarkdown" /></p>
            <p v-if="risk.sourcePart" class="risk-source">来源：{{ risk.sourcePart }}</p>
          </details>
        </details>
      </div>
      <p v-else class="empty-copy">当日无风险提示</p>
    </section>

    <div class="data-grid">
      <section class="panel">
        <div class="panel-heading"><h2>组合持仓</h2><span>{{ filteredPortfolios.length }} / {{ portfolioGroups.length }} 组</span></div>
        <div class="filters">
          <input v-model="portfolioQuery" type="search" placeholder="搜索组合 / 母组合" aria-label="搜索组合" />
          <select v-model="parentFilter" aria-label="按母组合筛选" :disabled="parentOptions.length === 0" :title="parentOptions.length === 0 ? '当前源缺少 parent_portfolio 字段' : ''">
            <option value="">{{ parentOptions.length === 0 ? '无母组合字段' : '全部母组合' }}</option>
            <option v-for="parent in parentOptions" :key="parent" :value="parent">{{ parent }}</option>
          </select>
          <label class="check-filter"><input v-model="onlyMovers" type="checkbox" /> 净值变动超 1%</label>
        </div>
        <div v-if="errors?.portfolios" class="block-error" role="alert">
          <span>{{ errors.portfolios }}</span>
          <button type="button" @click="$emit('retry')">重试</button>
        </div>
        <div class="table-wrap portfolio-table">
          <table>
            <thead><tr><th>组合</th><th>母组合</th><th>市值 (U)</th><th>较上一可用日</th></tr></thead>
            <tbody>
              <tr v-for="item in filteredPortfolios" :key="`${item.portfolio}-${item.parentPortfolio}`">
                <td class="primary-cell">{{ item.portfolio || '—' }}</td>
                <td>{{ item.parentPortfolio || '—' }}</td>
                <td>{{ formatAmount(item.value) }}</td>
                <td :class="trendClass(item.change)">{{ portfolioChange(item) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="!filteredPortfolios.length" class="empty-copy">没有符合筛选条件的组合</p>
        </div>
      </section>

      <section class="panel">
        <div class="panel-heading"><h2>负债</h2><span>{{ filteredDebts.length }} 行</span></div>
        <div class="filters">
          <input v-model="debtQuery" type="search" placeholder="搜索名称 / 中文名 / 列" aria-label="搜索负债" />
          <select v-model="debtCurrency" aria-label="按币种筛选">
            <option value="">全部币种</option>
            <option v-for="currency in debtCurrencies" :key="currency" :value="currency">{{ currency }}</option>
          </select>
        </div>
        <div v-if="errors?.debts" class="block-error" role="alert">
          <span>{{ errors.debts }}</span>
          <button type="button" @click="$emit('retry')">重试</button>
        </div>
        <div v-if="debtTotals.length" class="debt-totals">
          <span v-for="[currency, total] in debtTotals" :key="currency">
            {{ currency }} <strong>{{ formatAmount(total) }}</strong>
          </span>
        </div>
        <div class="table-wrap debt-table">
          <table>
            <thead><tr><th>名称</th><th>中文名 / 列</th><th>币种</th><th>金额</th><th>组合</th></tr></thead>
            <tbody>
              <tr v-for="(debt, index) in filteredDebts" :key="`${debt.name}-${index}`">
                <td class="primary-cell">{{ debt.name || '—' }}</td>
                <td>{{ [debt.chName, debt.columnName].filter(Boolean).join(' / ') || '—' }}</td>
                <td>{{ debt.currency || '—' }}</td>
                <td :class="trendClass(debt.amount)">{{ formatAmount(debt.amount) }}</td>
                <td>{{ debt.portfolio || '—' }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="!filteredDebts.length" class="empty-copy">没有符合筛选条件的负债</p>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
.analysis-tab { display: flex; flex-direction: column; gap: 18px; }
.block-error { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; padding: 10px 12px; border: 1px solid #fecaca; border-radius: 8px; background: #fef2f2; color: #b91c1c; font-size: 12px; }
.block-error button { border: 1px solid #fca5a5; background: white; color: #b91c1c; border-radius: 5px; padding: 3px 10px; cursor: pointer; }
.panel { padding: 20px 22px; background: white; border: 1px solid #eaf0f7; border-radius: 14px; scroll-margin-top: 84px; }
.panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.panel-heading h2 { font-size: 16px; }
.panel-heading span { color: #94a3b8; font-size: 12px; }
.panel-heading > div > span { display: block; margin-top: 4px; }
.status-tag { padding: 5px 10px; border-radius: 999px; background: #ecfdf5; color: #047857 !important; white-space: nowrap; }
.status-tag.warning { background: #fff7ed; color: #c2410c !important; }
.analysis-summary { padding: 14px 16px; border-left: 3px solid #3b82f6; background: #f8fafc; color: #475569; line-height: 1.9; margin-bottom: 16px; }
.attribution-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
.attribution-grid > div { padding: 12px; background: #f8fafc; border-radius: 9px; }
.attribution-grid span { display: block; color: #64748b; font-size: 12px; margin-bottom: 5px; }
.attribution-grid strong { font-size: 16px; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { padding: 10px 12px; border-bottom: 1px solid #f1f5f9; text-align: right; white-space: nowrap; }
th:first-child, td:first-child { text-align: left; }
th { color: #64748b; background: #f8fafc; font-weight: 600; }
.derivatives-grid { display: grid; grid-template-columns: 1fr 1.4fr; gap: 16px; margin-top: 18px; }
.derivatives-grid article { padding: 16px; border: 1px solid #eef2f7; border-radius: 10px; }
.derivatives-grid h3, .analysis-risk-list h3 { font-size: 14px; margin-bottom: 10px; }
dl { margin: 0; }
dl > div { display: flex; justify-content: space-between; gap: 12px; padding: 5px 0; font-size: 13px; }
dt { color: #64748b; } dd { margin: 0; font-variant-numeric: tabular-nums; }
.warning-copy { margin-top: 10px; color: #c2410c; font-size: 12px; }
.risk-group { padding: 12px 0; border-top: 1px solid #f1f5f9; }
.risk-group h4 { text-transform: uppercase; color: #64748b; font-size: 12px; margin-bottom: 6px; }
.risk-group p { color: #475569; line-height: 1.8; margin: 6px 0; }
.missing-analysis { padding: 24px; text-align: center; background: #f8fafc; border-radius: 10px; color: #64748b; }
.missing-analysis p { margin-top: 8px; color: #94a3b8; font-size: 13px; }
.risk-count { color: #c2410c !important; font-weight: 700; }
.risk-category { border: 1px solid #eef2f7; border-radius: 9px; margin-bottom: 8px; padding: 10px 12px; }
.risk-category > summary { cursor: pointer; font-weight: 600; color: #334155; }
.risk-category > summary span { color: #94a3b8; margin-left: 6px; }
.risk-item { margin: 8px 0 0 16px; padding: 8px 10px; background: #f8fafc; border-radius: 7px; }
.risk-item summary { cursor: pointer; color: #475569; line-height: 1.7; }
.risk-level { display: inline-block; margin-right: 8px; padding: 1px 6px; border-radius: 4px; background: #e2e8f0; font-size: 11px; }
.risk-level.critical { background: #fee2e2; color: #b91c1c; }
.risk-level.warning { background: #fef3c7; color: #92400e; }
.risk-raw { white-space: pre-wrap; color: #64748b; font-size: 12px; margin-top: 8px; }
.risk-source { color: #94a3b8; font-size: 11px; margin-top: 6px; }
.data-grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 18px; align-items: start; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.filters input, .filters select { height: 34px; padding: 0 10px; border: 1px solid #dbe3ef; border-radius: 7px; background: white; color: #334155; min-width: 0; }
.filters input { flex: 1 1 150px; }
.check-filter { display: flex; align-items: center; gap: 5px; color: #64748b; font-size: 12px; white-space: nowrap; }
.portfolio-table, .debt-table { max-height: 460px; overflow: auto; }
.primary-cell { font-weight: 600; color: #334155; }
.debt-totals { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.debt-totals span { padding: 5px 9px; border-radius: 6px; background: #f8fafc; color: #64748b; font-size: 12px; }
.debt-totals strong { color: #334155; margin-left: 4px; }
.empty-copy { padding: 28px; text-align: center; color: #94a3b8; }
.positive { color: #dc2626; }
.negative { color: #059669; }
@media (max-width: 1100px) {
  .attribution-grid { grid-template-columns: repeat(2, 1fr); }
  .derivatives-grid, .data-grid { grid-template-columns: 1fr; }
}
</style>
