<script setup lang="ts">
const { name } = defineProps<{ name: keyof typeof shapes }>();
</script>
<script lang="ts">
const shapes = {
  integration: 'M2 3h5v4H2zM9 9h5v4H9zM4.5 7v4H9',
  mapping: 'M2 4h2M2 12h2M12 4h2M12 12h2M4 4c5 0 3 8 8 8M4 12c5 0 3-8 8-8',
  schema: 'M3 3h4M3 3v10h3M3 8h3M8 8h5M8 13h5',
  payload: 'M4 1.5h5l3 3v10H4zM9 1.5v3h3',
  chevron: 'M6 4l4 4-4 4',
  close: 'M4 4l8 8M12 4l-8 8',
  expand: 'M2 3h5v10H2zM10 8h4M12 6v4',
  expandAll: 'M4 3l4 4 4-4M4 9l4 4 4-4',
  collapseAll: 'M4 7l4-4 4 4M4 13l4-4 4 4',
} as const;
</script>
<template>
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="shapes[name]" /></svg>
</template>
