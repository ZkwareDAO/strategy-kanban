<script setup lang="ts">
import { computed } from 'vue'
import { splitLineBreakLines } from '@/utils/lineBreak'

const props = defineProps<{
  /** 可能包含 <br> 类标签或换行符的自由文本 */
  text?: string | null
}>()

const lines = computed(() => splitLineBreakLines(props.text))
</script>

<template>
  <span class="line-break-text">
    <template v-for="(line, index) in lines" :key="index">
      <br v-if="index > 0" />{{ line }}
    </template>
  </span>
</template>
