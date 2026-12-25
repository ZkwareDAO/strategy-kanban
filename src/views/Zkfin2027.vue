<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { zkfin2027Repository } from '@/data/repository/zkfin2027Repository'
import type { Zkfin2027Report } from '@/models/zkfin2027'

type LoadStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error'
type SortDirection = 'none' | 'desc' | 'asc'

const indexStatus = ref<LoadStatus>('loading')
const indexError = ref('')
const dates = ref<string[]>([])
const selectedDate = ref('')

const reportStatus = ref<LoadStatus>('idle')
const reportError = ref('')
const report = ref<Zkfin2027Report | null>(null)
const sortDirection = ref<SortDirection>('none')

let indexSequence = 0
let reportSequence = 0

const dateOptions = computed(() => [...dates.value].sort((a, b) => b.localeCompare(a)))
const tokens = computed(() => report.value?.totals.tokens ?? [])
const unpriced = computed(() => report.value?.totals.unpriced ?? [])
const liabilities = computed(
  () => report.value?.liabilities ?? { items: [], totalU: null, pending: false },
)
const selfService = computed(() => report.value?.selfServiceBalance ?? null)

const configRows = computed(() => {
  const header = report.value?.header
  if (!header) return []
  const keys = [...new Set([
    ...Object.keys(header.configEffectiveDates),
    ...Object.keys(header.configSha256),
  ])]
  return keys.map((key) => {
    const fullSha = header.configSha256[key] ?? null
    return {
      key,
      effectiveDate: header.configEffectiveDates[key] ?? null,
      shortSha: fullSha ? shortSha(fullSha) : null,
      fullSha,
    }
  })
})

const sortedTokens = computed(() => {
  if (sortDirection.value === 'none') return tokens.value
  const factor = sortDirection.value === 'desc' ? -1 : 1
  return [...tokens.value].sort((a, b) => {
    const va = numericValue(a.valueU)
    const vb = numericValue(b.valueU)
    if (va === null && vb === null) return 0
    // 缺失值无论升降序都排在最后，避免看起来像 0 值
    if (va === null) return 1
    if (vb === null) return -1
    return (va - vb) * factor
  })
})

const sortAria = computed<'none' | 'ascending' | 'descending'>(() => {
  if (sortDirection.value === 'desc') return 'descending'
  if (sortDirection.value === 'asc') return 'ascending'
  return 'none'
})
const sortIndicator = computed(() => {
  if (sortDirection.value === 'desc') return '↓'
  if (sortDirection.value === 'asc') return '↑'
  return '↕'
})
const sortTitle = computed(() => {
  if (sortDirection.value === 'desc') return '按价值升序'
  if (sortDirection.value === 'asc') return '恢复原始顺序'
  return '按价值降序'
})

function numericValue(raw: string | null): number | null {
  if (raw === null || raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function show(raw: string | null | undefined): string {
  return raw === null || raw === undefined || raw === '' ? '—' : raw
}

function shortSha(sha: string): string {
  return sha.length > 12 ? sha.slice(0, 12) : sha
}

async function loadIndex(preferredDate?: string) {
  const sequence = ++indexSequence
  indexStatus.value = 'loading'
  indexError.value = ''
  let result
  try {
    result = await zkfin2027Repository.getIndex()
  } catch {
    result = null
  }
  if (sequence !== indexSequence) return
  if (!result || result.status === 'error') {
    indexStatus.value = 'error'
    indexError.value = '日期索引读取失败，请稍后重试'
    return
  }
  if (result.status === 'missing' || !result.value || result.value.dates.length === 0) {
    dates.value = []
    selectedDate.value = ''
    report.value = null
    reportStatus.value = 'idle'
    indexStatus.value = 'missing'
    return
  }
  dates.value = result.value.dates
  indexStatus.value = 'ready'
  const fallbackDate = [...dates.value].sort().at(-1)!
  const nextDate = preferredDate && dates.value.includes(preferredDate)
    ? preferredDate
    : result.value.latest || fallbackDate
  await loadReport(nextDate)
}

async function loadReport(date: string) {
  if (!date) return
  selectedDate.value = date
  sortDirection.value = 'none'
  const sequence = ++reportSequence
  reportStatus.value = 'loading'
  reportError.value = ''
  report.value = null
  let result
  try {
    result = await zkfin2027Repository.getReport(date)
  } catch {
    result = null
  }
  if (sequence !== reportSequence || selectedDate.value !== date) return
  if (!result || result.status === 'error') {
    reportStatus.value = 'error'
    reportError.value = `${date} 报告读取失败，请稍后重试`
    return
  }
  if (result.status === 'missing' || !result.value) {
    reportStatus.value = 'missing'
    return
  }
  report.value = result.value
  reportStatus.value = 'ready'
}

function onDateChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (!value || value === selectedDate.value || !dates.value.includes(value)) return
  void loadReport(value)
}

function retryIndex() {
  void loadIndex()
}

function retryReport() {
  if (selectedDate.value) void loadReport(selectedDate.value)
}

function toggleValueSort() {
  if (sortDirection.value === 'none') sortDirection.value = 'desc'
  else if (sortDirection.value === 'desc') sortDirection.value = 'asc'
  else sortDirection.value = 'none'
}

onMounted(() => {
  void loadIndex()
})
</script>

<template>
  <div class="zkfin2027-page">
    <section class="page-heading">
      <div>
        <p class="eyebrow">ZKFIN 2027</p>
        <h1>zkfin2027</h1>
        <p class="subtitle">新版 zkfin 报告只读展示，金额单位 U；仅展示数据，不改写报告。</p>
      </div>
      <div v-if="indexStatus === 'ready' && dateOptions.length > 0" class="date-tools">
        <label class="date-label" for="zkfin2027-date">数据日期</label>
        <select
          id="zkfin2027-date"
          class="date-select"
          :value="selectedDate"
          @change="onDateChange"
        >
          <option v-for="date in dateOptions" :key="date" :value="date">{{ date }}</option>
        </select>
        <span v-if="reportStatus === 'loading'" class="loading-hint">读取中…</span>
      </div>
    </section>

    <section v-if="indexStatus === 'loading'" class="state-card" aria-busy="true">
      正在读取日期索引…
    </section>
    <section v-else-if="indexStatus === 'error'" class="state-card error-card" role="alert">
      <h2>zkfin2027 数据暂不可用</h2>
      <p>{{ indexError }}</p>
      <button type="button" class="action-btn" @click="retryIndex">重试</button>
    </section>
    <section v-else-if="indexStatus === 'missing'" class="state-card">
      <h2>暂无 zkfin2027 数据</h2>
      <p>
        未找到可用的日期索引（index.json）。本地开发请将 reports 目录映射到
        public/zkfin2027-data，并生成 index.json。
      </p>
      <button type="button" class="action-btn" @click="retryIndex">重新检查</button>
    </section>

    <template v-else>
      <section v-if="reportStatus === 'loading'" class="state-card" aria-busy="true">
        正在读取 {{ selectedDate }} 报告…
      </section>
      <section v-else-if="reportStatus === 'error'" class="state-card error-card" role="alert">
        <h2>报告读取失败</h2>
        <p>{{ reportError }}</p>
        <button type="button" class="action-btn" @click="retryReport">重试</button>
      </section>
      <section v-else-if="reportStatus === 'missing'" class="state-card">
        <h2>该日暂无报告</h2>
        <p>未找到 {{ selectedDate }}/report.json，请切换日期或确认数据已同步。</p>
      </section>

      <template v-else-if="reportStatus === 'ready' && report">
        <section class="panel header-panel">
          <header class="panel-head">
            <div>
              <h2>报告信息</h2>
              <p class="panel-sub">
                数据日期 {{ show(report.header.date) }} · 数据时点 {{ show(report.header.dataTimepoint) }}
              </p>
            </div>
          </header>
          <dl class="meta-grid">
            <div class="meta-item">
              <dt>数据日期</dt>
              <dd>{{ show(report.header.date) }}</dd>
            </div>
            <div class="meta-item">
              <dt>数据时点</dt>
              <dd>{{ show(report.header.dataTimepoint) }}</dd>
            </div>
            <div class="meta-item">
              <dt>run_id</dt>
              <dd class="mono">{{ show(report.header.runId) }}</dd>
            </div>
            <div class="meta-item">
              <dt>规则版本</dt>
              <dd>{{ show(report.header.ruleVersion) }}</dd>
            </div>
            <div class="meta-item">
              <dt>生成时间</dt>
              <dd>{{ show(report.header.generatedAt) }}</dd>
            </div>
            <div class="meta-item wide">
              <dt>raw manifest 摘要</dt>
              <dd class="mono wrap">{{ show(report.header.rawManifestSummary) }}</dd>
            </div>
          </dl>
          <div v-if="configRows.length > 0" class="config-block">
            <h3>配置生效日与短 sha</h3>
            <div class="table-wrap">
              <table class="data-table compact-table">
                <thead>
                  <tr>
                    <th scope="col">配置项</th>
                    <th scope="col">生效日</th>
                    <th scope="col">短 sha</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in configRows" :key="row.key">
                    <td>{{ row.key }}</td>
                    <td>{{ show(row.effectiveDate) }}</td>
                    <td class="mono" :title="row.fullSha || ''">{{ show(row.shortSha) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section class="summary-grid" aria-label="资产汇总">
          <article class="summary-card">
            <span class="summary-label">总资产 U</span>
            <strong class="summary-value" data-metric="total-assets">
              {{ show(report.totals.totalAssetsU) }}
            </strong>
          </article>
          <article class="summary-card">
            <span class="summary-label">总负债 U</span>
            <strong class="summary-value" data-metric="total-liabilities">
              {{ show(report.totals.totalLiabilitiesU) }}
            </strong>
          </article>
          <article class="summary-card accent">
            <span class="summary-label">净资产 U</span>
            <strong class="summary-value" data-metric="net-assets">
              {{ show(report.totals.netAssetsU) }}
            </strong>
          </article>
        </section>

        <div v-if="report.totals.liabilitiesPending" class="alert-warn" role="status">
          liabilities_pending = true：负债明细存在待处理项，总负债与净资产仅供参考。
        </div>

        <div class="content-grid">
          <section class="panel token-panel">
            <header class="panel-head">
              <div>
                <h2>分代币明细</h2>
                <p class="panel-sub">
                  全量展示（含 0 值），共 {{ tokens.length }} 个代币；点击「价值 U」可排序。
                </p>
              </div>
            </header>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th scope="col">代币</th>
                    <th scope="col" class="num">数量</th>
                    <th scope="col" class="num">价格 U</th>
                    <th scope="col" class="num" :aria-sort="sortAria">
                      <button type="button" class="sort-btn" :title="sortTitle" @click="toggleValueSort">
                        价值 U <span class="sort-ind" aria-hidden="true">{{ sortIndicator }}</span>
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="sortedTokens.length === 0">
                    <td colspan="4" class="empty-cell">暂无代币明细</td>
                  </tr>
                  <tr v-for="(row, index) in sortedTokens" :key="`${row.token}-${index}`">
                    <td class="token-cell">{{ show(row.token) }}</td>
                    <td class="num">{{ show(row.quantity) }}</td>
                    <td class="num">{{ show(row.priceU) }}</td>
                    <td class="num value-cell">{{ show(row.valueU) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <div class="side-column">
            <section v-if="unpriced.length > 0" class="panel">
              <header class="panel-head">
                <div>
                  <h2>未定价代币 <span class="count-badge">{{ unpriced.length }}</span></h2>
                  <p class="panel-sub">缺少价格，未计入估值。</p>
                </div>
              </header>
              <div class="table-wrap">
                <table class="data-table compact-table">
                  <thead>
                    <tr>
                      <th scope="col">代币</th>
                      <th scope="col" class="num">数量</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(row, index) in unpriced" :key="`${row.token}-${index}`">
                      <td class="token-cell">{{ show(row.token) }}</td>
                      <td class="num">{{ show(row.quantity) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section class="panel self-service-panel">
              <header class="panel-head">
                <div>
                  <h2>自服务余额 <span class="tag-warn">不计入总资产</span></h2>
                  <p v-if="selfService" class="panel-sub">
                    {{ show(selfService.exchange) }} · {{ show(selfService.account) }} ·
                    {{ show(selfService.instrumentType) }}
                  </p>
                </div>
              </header>
              <template v-if="!selfService">
                <p class="empty-cell">暂无自服务余额数据</p>
              </template>
              <template v-else>
                <dl class="meta-grid compact">
                  <div class="meta-item">
                    <dt>exchange</dt>
                    <dd>{{ show(selfService.exchange) }}</dd>
                  </div>
                  <div class="meta-item">
                    <dt>account</dt>
                    <dd>{{ show(selfService.account) }}</dd>
                  </div>
                  <div class="meta-item">
                    <dt>ok</dt>
                    <dd>{{ selfService.ok === null ? '—' : String(selfService.ok) }}</dd>
                  </div>
                  <div class="meta-item">
                    <dt>collected_at</dt>
                    <dd>{{ show(selfService.collectedAt) }}</dd>
                  </div>
                </dl>
                <div v-if="selfService.ok === false" class="alert-danger" role="status">
                  <strong>余额读取降级：</strong>{{ show(selfService.message) }}
                  <span v-if="selfService.errorKind || selfService.httpStatus" class="degrade-detail">
                    （{{ show(selfService.errorKind || selfService.httpStatus) }}）
                  </span>
                </div>
                <div v-else-if="selfService.ok === null" class="alert-warn" role="status">
                  余额状态未知：{{ show(selfService.message) }}
                </div>
                <div class="table-wrap">
                  <table class="data-table compact-table">
                    <thead>
                      <tr>
                        <th scope="col">币种</th>
                        <th scope="col" class="num">equity</th>
                        <th scope="col" class="num">available</th>
                        <th scope="col" class="num">margin_used</th>
                        <th scope="col" class="num">unrealized_pnl</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-if="selfService.balances.length === 0">
                        <td colspan="5" class="empty-cell">暂无余额明细</td>
                      </tr>
                      <tr v-for="(row, index) in selfService.balances" :key="`${row.currency}-${index}`">
                        <td>{{ show(row.currency) }}</td>
                        <td class="num value-cell">{{ show(row.equity) }}</td>
                        <td class="num">{{ show(row.available) }}</td>
                        <td class="num">{{ show(row.marginUsed) }}</td>
                        <td class="num">{{ show(row.unrealizedPnl) }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </template>
            </section>
          </div>
        </div>

        <section class="panel liabilities-panel">
          <header class="panel-head">
            <div>
              <h2>负债明细 <span class="count-badge">{{ liabilities.items.length }}</span></h2>
              <p class="panel-sub">金额单位 U；明细合计 {{ show(liabilities.totalU) }}。</p>
            </div>
          </header>
          <div v-if="liabilities.pending" class="alert-warn" role="status">
            liabilities.pending = true：负债明细尚未完整。
          </div>
          <div class="table-wrap">
            <table class="data-table liabilities-table">
              <thead>
                <tr>
                  <th scope="col">名称</th>
                  <th scope="col">类型</th>
                  <th scope="col">币种</th>
                  <th scope="col" class="num">金额</th>
                  <th scope="col" class="num">价格 U</th>
                  <th scope="col" class="num">价值 U</th>
                  <th scope="col">备注</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="liabilities.items.length === 0">
                  <td colspan="7" class="empty-cell">暂无负债明细</td>
                </tr>
                <tr v-for="(item, index) in liabilities.items" :key="`${item.name ?? 'item'}-${index}`">
                  <td>{{ show(item.name) }}</td>
                  <td>{{ show(item.kind) }}</td>
                  <td>{{ show(item.currency) }}</td>
                  <td class="num">{{ show(item.amount) }}</td>
                  <td class="num">{{ show(item.priceU) }}</td>
                  <td class="num value-cell">{{ show(item.valueU) }}</td>
                  <td class="note-cell">{{ show(item.note) }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <th colspan="5" scope="row" class="total-label">合计 U</th>
                  <td class="num value-cell" data-metric="liabilities-total">
                    {{ show(liabilities.totalU) }}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped lang="scss">
.zkfin2027-page {
  max-width: 1520px;
  margin: 0 auto;
  padding: 28px 24px 52px;
}

.page-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 20px;
}

.eyebrow {
  color: #0f766e;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 1.6px;
  margin-bottom: 5px;
}

h1 {
  font-size: 28px;
  letter-spacing: -0.4px;
}

.subtitle {
  margin-top: 6px;
  color: #64748b;
  font-size: 13px;
}

.date-tools {
  display: flex;
  align-items: center;
  gap: 10px;
}

.date-label {
  color: #475569;
  font-size: 13px;
  white-space: nowrap;
}

.date-select {
  height: 34px;
  padding: 0 10px;
  border: 1px solid #dbe3ef;
  border-radius: 8px;
  background: #fff;
  color: #1e293b;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
  }
}

.loading-hint {
  color: #64748b;
  font-size: 12px;
}

.state-card {
  padding: 44px 24px;
  text-align: center;
  background: #fff;
  border: 1px dashed #cbd5e1;
  border-radius: 14px;
  color: #64748b;

  h2 {
    font-size: 18px;
    margin-bottom: 8px;
  }

  p {
    font-size: 13px;
    line-height: 1.7;
  }
}

.error-card {
  border-color: #fecaca;
  background: #fff7f7;
  color: #b91c1c;
}

.action-btn {
  margin-top: 14px;
  height: 34px;
  padding: 0 18px;
  border: 1px solid #bfdbfe;
  border-radius: 8px;
  background: #eff6ff;
  color: #1d4ed8;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    border-color: #93c5fd;
    background: #dbeafe;
  }
}

.panel {
  min-width: 0;
  padding: 20px 22px;
  background: #fff;
  border: 1px solid #eaf0f7;
  border-radius: 16px;
  box-shadow: 0 6px 22px rgba(30, 64, 175, 0.055);
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;

  h2 {
    font-size: 16px;
    letter-spacing: 0.2px;
  }
}

.panel-sub {
  margin-top: 4px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
}

.header-panel {
  margin-bottom: 16px;
}

.meta-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px 18px;
  margin: 0;

  &.compact {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin-bottom: 12px;
  }
}

.meta-item {
  min-width: 0;

  &.wide {
    grid-column: 1 / -1;
  }

  dt {
    color: #94a3b8;
    font-size: 11px;
    letter-spacing: 0.3px;
    margin-bottom: 2px;
  }

  dd {
    margin: 0;
    color: #1e293b;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.wrap {
  overflow-wrap: anywhere;
  word-break: break-word;
}

.config-block {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid #eef2f7;

  h3 {
    font-size: 13px;
    color: #334155;
    margin-bottom: 8px;
  }
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 14px;
}

.summary-card {
  padding: 18px 20px;
  background: #fff;
  border: 1px solid #eaf0f7;
  border-radius: 14px;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.045);
  display: flex;
  flex-direction: column;
  gap: 6px;

  &.accent {
    border-color: #bfdbfe;
    background: linear-gradient(135deg, #f8fbff, #eff6ff);
  }
}

.summary-label {
  color: #64748b;
  font-size: 12px;
  font-weight: 500;
}

.summary-value {
  color: #0f172a;
  font-size: 24px;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.3px;
  overflow-wrap: anywhere;
}

.alert-warn {
  margin-bottom: 14px;
  padding: 10px 14px;
  border: 1px solid #fde68a;
  border-radius: 10px;
  background: #fffbeb;
  color: #92400e;
  font-size: 13px;
}

.alert-danger {
  margin-bottom: 12px;
  padding: 10px 14px;
  border: 1px solid #fecaca;
  border-radius: 10px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 13px;
  overflow-wrap: anywhere;
}

.degrade-detail {
  color: #dc2626;
}

.content-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.65fr) minmax(300px, 1fr);
  gap: 16px;
  align-items: start;
  margin-bottom: 16px;
}

.side-column {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.token-panel {
  min-width: 0;
}

.liabilities-panel {
  margin-bottom: 8px;
}

.count-badge {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 20px;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 999px;
  background: #eef2ff;
  color: #4338ca;
  font-size: 11px;
  font-weight: 600;
  vertical-align: middle;
}

.tag-warn {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #fff7ed;
  color: #c2410c;
  font-size: 11px;
  font-weight: 600;
  vertical-align: middle;
}

.table-wrap {
  width: 100%;
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 13px;

  th,
  td {
    padding: 9px 12px;
    text-align: left;
    border-bottom: 1px solid #eef2f7;
    vertical-align: top;
  }

  thead th {
    background: #f8fafc;
    color: #475569;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }

  tbody tr:hover td {
    background: #fafcff;
  }

  tfoot th,
  tfoot td {
    border-bottom: 0;
    border-top: 1px solid #dbe3ef;
    background: #f8fafc;
    font-weight: 600;
  }

  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .value-cell {
    color: #0f172a;
    font-weight: 600;
  }
}

.token-cell {
  font-weight: 500;
  overflow-wrap: anywhere;
}

.note-cell {
  min-width: 220px;
  max-width: 420px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.empty-cell {
  padding: 22px 12px;
  text-align: center;
  color: #94a3b8;
}

.data-table .total-label {
  text-align: right;
}

.compact-table {
  th,
  td {
    padding: 7px 10px;
  }
}

.sort-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;

  &:hover {
    color: #1d4ed8;
  }

  &:focus-visible {
    outline: 2px solid #93c5fd;
    outline-offset: 2px;
    border-radius: 4px;
  }
}

.sort-ind {
  display: inline-block;
  min-width: 12px;
  color: #2563eb;
  font-size: 12px;
}

@media (max-width: 1080px) {
  .content-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 800px) {
  .zkfin2027-page {
    padding: 20px 14px 40px;
  }

  .page-heading {
    flex-direction: column;
    align-items: flex-start;
  }

  .summary-grid {
    grid-template-columns: 1fr;
  }

  .meta-grid.compact {
    grid-template-columns: 1fr;
  }
}
</style>
