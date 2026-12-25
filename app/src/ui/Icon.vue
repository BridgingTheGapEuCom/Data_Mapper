<script setup lang="ts">
const { name } = defineProps<{ name: keyof typeof shapes }>();
</script>
<script lang="ts">
const shapes = {
  integration: 'M2 3h5v4H2zM9 9h5v4H9zM4.5 7v4H9',
  mapping: 'M2 4h2M2 12h2M12 4h2M12 12h2M4 4c5 0 3 8 8 8M4 12c5 0 3-8 8-8',
  schema: 'M3 3h4M3 3v10h3M3 8h3M8 8h5M8 13h5',
  payload: 'M4 1.5h5l3 3v10H4zM9 1.5v3h3',
  import: 'M8 2v8M4.5 6.5L8 10l3.5-3.5M2.5 13.5h11',
  export: 'M8 10V2M4.5 5.5L8 2l3.5 3.5M2.5 13.5h11',
  chevron: 'M6 4l4 4-4 4',
  undo: 'M6 3L3 6l3 3M3 6h6.5a3.5 3.5 0 0 1 0 7H6',
  redo: 'M10 3l3 3-3 3M13 6H6.5a3.5 3.5 0 0 0 0 7H10',
  copy: 'M13 8H3.5M7 4.5L3.5 8 7 11.5',
  value: 'M3.5 6h9M3.5 10h9',
  function: 'M11.5 3.2c-2.2-.8-3.3.2-3.7 2.3L6.7 11c-.4 2-1.4 2.6-3.2 2M5.2 7h5.6',
  words: 'M3 4h10M3 8h10M3 12h6',
  branch: 'M2.5 8H5l3-4h5M5 8l3 4h5M11 2l2 2-2 2M11 10l2 2-2 2',
  loop: 'M3 7.5a5 5 0 0 1 8.7-2.8L13 6M13 3v3h-3M13 8.5a5 5 0 0 1-8.7 2.8L3 10M3 13v-3h3',
  reuse: 'M6 6h7.5v7.5H6zM10 6V2.5H2.5V10H6',
  whole: 'M13 6H5M13 10H5M6.5 3.5L3 8l3.5 4.5',
  omitted: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11M4.2 4.2l7.6 7.6',
  up: 'M8 13V3.5M4.5 7L8 3.5 11.5 7',
  link: 'M2 8h9M8 4.5L11.5 8 8 11.5M14 3v10',
  close: 'M4 4l8 8M12 4l-8 8',
  expand: 'M2 3h5v10H2zM10 8h4M12 6v4',
  together: 'M2 8h12M5 2v3.5M3 3.5l2 2 2-2M11 14v-3.5M9 12.5l2-2 2 2',
  table: 'M2 3.5h12v9H2zM8 3.5v9M10 6.5h2M10 9.5h2',
  larger: 'M9.5 2.5h4v4M13.5 2.5l-5 5M6.5 13.5h-4v-4M2.5 13.5l5-5',
  smaller: 'M13 7H9V3M9 7l4.5-4.5M3 9h4v4M7 9l-4.5 4.5',
  expandAll: 'M4 3l4 4 4-4M4 9l4 4 4-4',
  collapseAll: 'M4 7l4-4 4 4M4 13l4-4 4 4',
} as const;
</script>
<template>
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path vector-effect="non-scaling-stroke" :d="shapes[name]" /></svg>
</template>
