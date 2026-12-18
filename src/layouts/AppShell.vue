<script setup lang="ts">
import TopNav from '@/components/layout/TopNav.vue'
</script>

<template>
  <div class="app-shell">
    <TopNav />
    <main class="app-main">
      <router-view />
    </main>
  </div>
</template>

<style scoped>
.app-shell {
  min-height: 100vh;
}

.app-main {
  min-height: calc(100vh - 64px);
}
</style>
