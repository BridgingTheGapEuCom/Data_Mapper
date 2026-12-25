<script setup lang="ts">
// A tree with its filter and the buttons that open and close it. The filter stays in place while the tree scrolls.
import { nextTick, ref, useTemplateRef } from 'vue';
import type { Drag, TreeNode } from '../../domain/tree';
import Icon from '../Icon.vue';
import SchemaTree from './SchemaTree.vue';

const { roots, label, noun = 'fields' } = defineProps<{ drag?: Drag; roots: TreeNode[]; label: string; noun?: string; selected?: string; info?: (node: TreeNode) => { notes: string[]; tone?: string; cell?: string }; cellWidth?: number }>();
const tree = useTemplateRef('tree');
const expanded = defineModel<string[]>('expanded', { required: true });
defineEmits<{ select: [node: TreeNode]; menu: [node: TreeNode, row: HTMLElement] }>();
const filter = ref(''), matches = ref(0);

/** Opens what is around a row and moves the focus to it. */
async function open(around: string[]) {
  filter.value = '';
  expanded.value = [...new Set([...expanded.value, ...around])];
  await nextTick();
}
async function reveal(key: string, around: string[]) {
  await open(around);
  await tree.value?.focusRow(key);
}
defineExpose({ open, reveal, place: (keys: string[]) => tree.value?.place(keys), border: (y: number) => tree.value?.border(y) ?? y, bring: (keys: string[], y: number, main?: string[]) => tree.value?.bring(keys, y, main) ?? y, box: () => tree.value?.box });

/** Definitions that use each other can give more rows than anybody can read, or the browser can hold. */
const MOST = 5000;
function expandAll() {
  const keys: string[] = [];
  // A definition inside itself is opened once.
  (function visit(nodes: TreeNode[]) {
    for (const n of nodes) if (keys.length < MOST && n.children && new Set(n.inside).size === (n.inside?.length ?? 0)) { keys.push(n.key); visit(n.children()); }
  })(roots);
  expanded.value = keys;
}
</script>
<template>
  <div class="panel" :style="{ '--bar': `${tree?.bar ?? 0}px` }">
    <div class="tools">
      <input v-model="filter" type="search" :placeholder="`Filter ${noun}`" :aria-label="`Filter ${noun} of ${label}`" @keydown.esc="filter = ''" />
      <button class="icon" :disabled="!!filter" :aria-label="`Expand all of ${label}`" title="Expand all" @click="expandAll"><Icon name="expandAll" /></button>
      <button class="icon" :disabled="!!filter" :aria-label="`Collapse all of ${label}`" title="Collapse all" @click="expanded = []"><Icon name="collapseAll" /></button>
      <slot name="tools" />
    </div>
    <p class="hidden" role="status">{{ filter ? `${matches} ${noun} match` : '' }}</p>
    <SchemaTree ref="tree" v-model:expanded="expanded" :roots :label :filter :selected :info :cell-width :drag @menu="(node, row) => $emit('menu', node, row)" @select="$emit('select', $event)" @matches="matches = $event">
      <template #cell="{ node, active }"><slot name="cell" :node :active /></template>
      <template #action="{ node }"><slot name="action" :node /></template>
    </SchemaTree>
  </div>
</template>
<style scoped>
.panel { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.tools { display: flex; align-items: center; gap: 2px; height: var(--bar-height); flex: none; padding: 0 6px; border-bottom: 1px solid var(--line); }
.tools input { flex: 1; min-width: 0; margin-right: 4px; }
</style>
