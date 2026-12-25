<script setup lang="ts">
// Changes the width of the panel before it, or with "after" of the one after it, with the mouse or the arrow keys.
const { label, min, max = 900, after } = defineProps<{ after?: boolean; label: string; min: number; max?: number }>();
const width = defineModel<number>({ required: true });
const set = (w: number) => { width.value = Math.round(Math.min(max, Math.max(min, w))); };

// The browser's own dragging is prevented: when a column grows under the pointer, it would take a row along.
function drag(e: PointerEvent) {
  if (e.button) return;
  const handle = e.currentTarget as HTMLElement, side = after ? -1 : 1, start = e.clientX - side * width.value;
  handle.focus({ preventScroll: true });
  handle.setPointerCapture(e.pointerId);
  const move = (m: PointerEvent) => set(side * (m.clientX - start));
  handle.addEventListener('pointermove', move);
  handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true });
}
function key(e: KeyboardEvent) {
  const next = { ArrowLeft: width.value - (after ? -10 : 10), ArrowRight: width.value + (after ? -10 : 10), Home: min, End: max }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  set(next);
}
</script>
<template>
  <div class="handle" role="separator" tabindex="0" aria-orientation="vertical" :aria-label="label" :aria-valuenow="width" :aria-valuemin="min" :aria-valuemax="max" @pointerdown="drag" @mousedown.prevent @keydown="key" />
</template>
<style scoped>
.handle { width: 7px; flex: none; cursor: col-resize; touch-action: none; border-left: 1px solid var(--line); }
.handle:hover, .handle:focus-visible { background: var(--selected); border-color: var(--accent); }
</style>
