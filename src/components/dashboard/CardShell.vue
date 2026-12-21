<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import type { DashboardCard } from '@/services/dailyDashboard'

defineProps<{
  title: string
  card: DashboardCard<unknown>
  linkTo?: RouteLocationRaw
  linkText?: string
  updatedAt?: string
  /** 非空时 ready 且无数据也保留卡片，并在内容区显示该占位文案 */
  emptyText?: string
}>()

defineEmits<{ retry: [] }>()
</script>

<template>
  <section
    v-if="card.status !== 'ready' || card.hasData || !!emptyText"
    class="dashboard-card"
    :class="{ 'is-loading': card.status === 'loading', 'is-empty': card.status === 'ready' && !card.hasData }"
  >
    <header class="card-header">
      <div>
        <h2>{{ title }}</h2>
        <span v-if="updatedAt" class="updated-at">截至 {{ updatedAt }}</span>
      </div>
      <router-link v-if="linkTo" :to="linkTo" class="card-link">
        {{ linkText || '查看详情' }} →
      </router-link>
    </header>

    <div v-if="card.status === 'loading'" class="card-state" aria-busy="true">
      <div class="skeleton skeleton-metrics" />
      <div class="skeleton skeleton-row" />
      <div class="skeleton skeleton-row short" />
    </div>
    <div v-else-if="card.status === 'error'" class="card-state error-state">
      <span>{{ card.error || '数据读取失败' }}</span>
      <button type="button" @click="$emit('retry')">重试</button>
    </div>
    <div v-else-if="emptyText && !card.hasData" class="card-state card-empty">
      <span>{{ emptyText }}</span>
    </div>
    <div v-else class="card-content">
      <slot />
    </div>
  </section>
</template>

<style scoped lang="scss">
.dashboard-card {
  min-width: 0;
  min-height: 310px;
  padding: 22px;
  background: var(--color-card);
  border: 1px solid #eaf0f7;
  border-radius: 16px;
  box-shadow: 0 6px 22px rgba(30, 64, 175, 0.055);
  display: flex;
  flex-direction: column;
}

.card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;

  h2 {
    font-size: 17px;
    letter-spacing: 0.2px;
  }
}

.updated-at {
  display: block;
  margin-top: 4px;
  color: #94a3b8;
  font-size: 12px;
}

.card-link {
  flex: none;
  color: #2563eb;
  font-size: 13px;
}

.card-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.card-state {
  flex: 1;
  min-height: 210px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: #64748b;
}

.error-state button {
  border: 1px solid #bfdbfe;
  background: #eff6ff;
  color: #2563eb;
  border-radius: 7px;
  padding: 6px 16px;
  cursor: pointer;
}

.card-empty {
  border: 1px dashed #e2e8f0;
  border-radius: 12px;
  background: #f8fafc;
  font-size: 14px;
}

.skeleton {
  border-radius: 8px;
  background: linear-gradient(90deg, #f1f5f9 25%, #e8eef6 37%, #f1f5f9 63%);
  background-size: 400% 100%;
  animation: shimmer 1.4s ease infinite;
}

.skeleton-metrics {
  height: 70px;
  margin-bottom: 22px;
}

.skeleton-row {
  height: 34px;
  margin-top: 12px;
}

.skeleton-row.short {
  width: 72%;
}

@keyframes shimmer {
  0% { background-position: 100% 50%; }
  100% { background-position: 0 50%; }
}
</style>
