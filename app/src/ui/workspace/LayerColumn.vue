<script setup lang="ts">
import { computed } from 'vue';
import type { TreeNode } from '../../domain/tree';
import type { Column } from '../../domain/workspace';
import Icon from '../Icon.vue';
import TreePanel from '../tree/TreePanel.vue';

const { column, opened, selected } = defineProps<{ column: Column; opened: string[]; selected?: string }>();
const expanded = defineModel<string[]>('expanded', { required: true });
const emit = defineEmits<{ select: [node: TreeNode]; toggle: [key: string] }>();

const canOpen = (n: TreeNode) => !column.view && (n.kind === 'section' || n.kind === 'part') && Boolean(n.children);
const name = computed(() => column.subtitle ? `${column.title}, ${column.subtitle}` : column.title);
// The same action for the keyboard: it works on the selected message or part.
const target = computed(() => {
  const visit = (nodes: TreeNode[]): TreeNode | undefined => {
    for (const n of nodes) {
      if (n.key === selected) return canOpen(n) ? n : undefined;
      const inner = n.kind === 'field' ? undefined : visit(n.children?.() ?? []);
      if (inner) return inner;
    }
  };
  return visit(column.roots);
});
const words = (n?: TreeNode) => !n ? 'Select a message or a part to open it in its own column' : opened.includes(n.key) ? `Close the column of ${n.label}` : `Open ${n.label} in its own column`;
</script>
<template>
  <section class="layer" :class="{ view: column.view }" :aria-label="name">
    <header>
      <div class="title">
        <h2 class="cut" :title="column.title">{{ column.title }}</h2>
        <button v-if="column.view" class="icon" :aria-label="`Close the column ${name}`" title="Close this column" @click="emit('toggle', column.view)"><Icon name="close" /></button>
      </div>
      <p class="cut" :title="column.subtitle">{{ column.subtitle }}&nbsp;</p>
      <p class="cut muted" :title="column.detail">{{ column.detail }}&nbsp;</p>
    </header>
    <TreePanel v-model:expanded="expanded" :roots="column.roots" :label="name" :selected @select="emit('select', $event)">
      <template v-if="!column.view" #tools>
        <button class="icon" :disabled="!target" :aria-label="words(target)" :title="words(target)" @click="emit('toggle', target!.key)"><Icon name="expand" /></button>
      </template>
      <template #action="{ node }">
        <button v-if="canOpen(node)" class="icon own" :class="{ on: opened.includes(node.key) }" tabindex="-1" :aria-label="words(node)" :title="words(node)" @click.stop="emit('toggle', node.key)"><Icon name="expand" /></button>
      </template>
    </TreePanel>
  </section>
</template>
<style scoped>
.layer { display: flex; flex-direction: column; height: 100%; min-width: 0; background: var(--bg); }
header { padding: 6px 10px; border-bottom: 1px solid var(--line); background: var(--panel); }
.view header { background: var(--selected); }
.title { display: flex; align-items: center; height: 24px; }
.title h2 { flex: 1; font-size: 14px; }
.own { width: 24px; height: 24px; color: var(--muted); }
.own.on { color: var(--accent); background: var(--selected); }
</style>
