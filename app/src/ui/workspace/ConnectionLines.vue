<script setup lang="ts">
// The lines are only between the columns, and behind them: a column hides them and gets every click on it.
import type { Line } from '../../domain/connections';

export interface DrawnLine extends Line { path: string; ends: { x: number; y: number; edge?: 'above' | 'below' }[] }
const { lines, related, chosen } = defineProps<{ lines: DrawnLine[]; width: number; height: number; related?: ReadonlySet<string>; chosen?: string }>();
defineEmits<{ choose: [relation: string] }>();
const look = (l: DrawnLine) => ({ dim: related && !related.has(l.id), strong: related?.has(l.id), chosen: l.relation === chosen, condition: l.role === 'condition' });
const triangle = (e: { x: number; y: number; edge?: string }) => e.edge === 'above' ? `M ${e.x - 5} ${e.y + 6} h 10 l -5 -7 z` : `M ${e.x - 5} ${e.y - 6} h 10 l -5 7 z`;
</script>
<template>
  <!-- Everything here can also be reached from the fields, so assistive technology does not need the drawing. -->
  <svg :width :height aria-hidden="true">
    <g v-for="l in lines" :key="l.id" :class="look(l)" :data-relation="l.relation" @click="$emit('choose', l.relation)">
      <path class="hit" :d="l.path" />
      <path class="line" :d="l.path" />
      <template v-for="(e, i) in l.ends" :key="i">
        <path v-if="e.edge" class="end" :d="triangle(e)" />
        <circle v-else class="end" :cx="e.x" :cy="e.y" :r="l.relation === chosen ? 5 : 3" />
      </template>
    </g>
  </svg>
</template>
<style scoped>
svg { position: absolute; left: 0; pointer-events: none; }
path { fill: none; }
.hit { stroke: transparent; stroke-width: 14; pointer-events: stroke; cursor: pointer; }
.line { stroke: var(--link); stroke-width: 1.5; }
.end { fill: var(--link); }
.condition .line { stroke-dasharray: 4 4; }
.dim { opacity: 0.4; }
.strong .line { stroke: var(--accent); stroke-width: 2.5; }
.strong .end { fill: var(--accent); }
.chosen .line { stroke-width: 4; }
g:hover .line { stroke-width: 3; }
</style>
