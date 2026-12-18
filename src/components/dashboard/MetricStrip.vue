<script setup lang="ts">
export interface HomeMetric {
  label: string
  value: string
  tone?: 'positive' | 'negative' | 'neutral'
  hint?: string
}

defineProps<{ metrics: HomeMetric[] }>()
</script>

<template>
  <div class="metric-strip">
    <div v-for="metric in metrics" :key="metric.label" class="metric">
      <span class="metric-label">{{ metric.label }}</span>
      <strong class="metric-value" :class="metric.tone || 'neutral'">{{ metric.value }}</strong>
      <span v-if="metric.hint" class="metric-hint">{{ metric.hint }}</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
.metric-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
  gap: 8px;
}

.metric {
  min-width: 0;
  padding: 10px 11px;
  border-radius: 10px;
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.metric-label {
  color: #64748b;
  font-size: 12px;
  white-space: nowrap;
}

.metric-value {
  color: #0f172a;
  font-size: 18px;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.metric-hint {
  color: #94a3b8;
  font-size: 11px;
}

.positive { color: #dc2626; }
.negative { color: #059669; }
.neutral { color: #0f172a; }
</style>
