<script setup lang="ts">
// A tree with its filter and the buttons that open and close it. The filter stays in place while the tree scrolls.
import { ref } from 'vue';
import type { TreeNode } from '../../domain/tree';
import Icon from '../Icon.vue';
import SchemaTree from './SchemaTree.vue';

const { roots, label, noun = 'fields' } = defineProps<{ roots: TreeNode[]; label: string; noun?: string; selected?: string }>();
const expanded = defineModel<string[]>('expanded', { required: true });
defineEmits<{ select: [node: TreeNode] }>();
const filter = ref(''), matches = ref(0);

function expandAll() {
  const keys: string[] = [];
  // A definition inside itself is opened once.
  (function visit(nodes: TreeNode[]) {
    for (const n of nodes) if (n.children && new Set(n.inside).size === (n.inside?.length ?? 0)) { keys.push(n.key); visit(n.children()); }
  })(roots);
  expanded.value = keys;
}
</script>
<template>
  <div class="panel">
    <div class="tools">
      <input v-model="filter" type="search" :placeholder="`Filter ${noun}`" :aria-label="`Filter ${noun} of ${label}`" @keydown.esc="filter = ''" />
      <button class="icon" :disabled="!!filter" :aria-label="`Expand all of ${label}`" title="Expand all" @click="expandAll"><Icon name="expandAll" /></button>
      <button class="icon" :disabled="!!filter" :aria-label="`Collapse all of ${label}`" title="Collapse all" @click="expanded = []"><Icon name="collapseAll" /></button>
      <slot name="tools" />
    </div>
    <p class="hidden" role="status">{{ filter ? `${matches} ${noun} match` : '' }}</p>
    <SchemaTree v-model:expanded="expanded" :roots :label :filter :selected @select="$emit('select', $event)" @matches="matches = $event">
      <template #action="{ node }"><slot name="action" :node /></template>
    </SchemaTree>
  </div>
</template>
<style scoped>
.panel { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.tools { display: flex; gap: 2px; padding: 4px 6px; border-bottom: 1px solid var(--line); }
.tools input { flex: 1; min-width: 0; }
</style>
