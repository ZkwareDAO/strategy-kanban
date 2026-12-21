<script setup lang="ts">
import RunCard from './RunCard.vue'
import type { DashboardCard, ReplayCardData } from '@/services/dailyDashboard'

defineProps<{ card: DashboardCard<ReplayCardData>; day: string; emptyText?: string }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <RunCard mode="replay" :card="card" :day="day" :empty-text="emptyText" @retry="$emit('retry')" />
</template>
