<script setup lang="ts">
import RunCard from './RunCard.vue'
import type { DashboardCard, ReplayCardData } from '@/services/dailyDashboard'

defineProps<{ card: DashboardCard<ReplayCardData>; day: string }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <RunCard mode="discovery" :card="card" :day="day" @retry="$emit('retry')" />
</template>
