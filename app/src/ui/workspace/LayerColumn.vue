<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import type { Cell } from '../../domain/cells';
import type { Level } from '../../domain/connections';
import type { Drag, TreeNode } from '../../domain/tree';
import type { Column } from '../../domain/workspace';
import Icon from '../Icon.vue';
import SplitHandle from '../SplitHandle.vue';
import TreePanel from '../tree/TreePanel.vue';
import CellText from './CellText.vue';

export interface RowState { filled: number; read: number; level?: Level; related: boolean; mark?: 'picked' | 'goal' }
/** "mapping" is there when something can fill this layer. "width" is that of the column without its Mapping column. */
const { column, opened, selected, state, cell, mapping, width } = defineProps<{ drag: Drag; column: Column; opened: string[]; selected?: string; state: (key: string) => RowState; cell: (node: TreeNode) => Cell | undefined; mapping?: { shown: boolean; width: number }; width: number }>();
const expanded = defineModel<string[]>('expanded', { required: true });
const emit = defineEmits<{ select: [node: TreeNode]; toggle: [key: string]; card: [node: TreeNode, from: HTMLElement]; cell: [node: TreeNode, cell: Cell, from: HTMLElement]; mapping: [shown: boolean]; divide: [width: number] }>();

const panel = useTemplateRef('panel');
defineExpose({
  place: (keys: string[]) => panel.value?.place(keys),
  reveal: (key: string, around: string[]) => panel.value?.reveal(key, around),
  open: (around: string[]) => panel.value?.open(around),
  border: (y: number) => panel.value?.border(y) ?? y,
  bring: (keys: string[], y: number, main?: string[]) => panel.value?.bring(keys, y, main) ?? y,
  box: () => panel.value?.box(),
});

const canOpen = (n: TreeNode) => !column.view && (n.kind === 'section' || n.kind === 'part') && Boolean(n.children);
const name = computed(() => column.subtitle ? `${column.title}, ${column.subtitle}` : column.title);
const chosen = computed(() => {
  // The keys of fields start with the key of what contains them, so only one branch has to be opened.
  const visit = (nodes: TreeNode[]): TreeNode | undefined => {
    for (const n of nodes) {
      if (n.key === selected) return n;
      const inner = n.kind !== 'field' && n.kind !== 'part' || selected?.startsWith(`${n.key}/`) ? visit(n.children?.() ?? []) : undefined;
      if (inner) return inner;
    }
  };
  return selected ? visit(column.roots) : undefined;
});
// The same actions for the keyboard: they work on the selected row.
const target = computed(() => chosen.value && canOpen(chosen.value) ? chosen.value : undefined);
const words = (n?: TreeNode) => !n ? 'Select a message or a part to open it in its own column' : opened.includes(n.key) ? `Close the column of ${n.label}` : `Open ${n.label} in its own column`;

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
function linkWords(n: TreeNode) {
  const s = state(n.key);
  return [s.filled && `filled by ${many(s.filled, 'operation')}`, s.read && `read by ${many(s.read, 'operation')}`].filter(Boolean).join(', ');
}
const cellWidth = computed(() => mapping?.shown ? mapping.width : undefined);
/** A part without operations has only the words that the workspace has for it, such as "No mapping yet". */
const cellOf = (n: TreeNode): Cell | undefined => cell(n) ?? (n.kind === 'part' && n.detail ? { text: n.detail, relations: [], quiet: true } : undefined);
const info = (n: TreeNode) => {
  const s = state(n.key);
  // The text of the cell has the same place in the spoken row as on the screen.
  return { cell: cellWidth.value ? cellOf(n)?.text : undefined, notes: [linkWords(n), s.level && `has ${s.level === 'error' ? 'an error' : 'a warning'}`].filter(x => typeof x === 'string' && x) as string[], tone: [s.related && 'related', s.mark].filter(Boolean).join(' ') || undefined };
};
const cardWords = computed(() => chosen.value && linkWords(chosen.value) ? `Show the mappings of ${chosen.value.label}` : chosen.value ? `${chosen.value.label} has no mappings` : 'Select a field to show its mappings');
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
    <TreePanel ref="panel" v-model:expanded="expanded" :roots="column.roots" :label="name" :selected :info :cell-width :drag @select="emit('select', $event)" @menu="(node, row) => linkWords(node) && emit('card', node, row)">
      <template #tools>
        <button class="icon" :disabled="!chosen || !linkWords(chosen)" :aria-label="cardWords" :title="cardWords" @click="emit('card', chosen!, $event.currentTarget as HTMLElement)"><Icon name="link" /></button>
        <button v-if="!column.view" class="icon" :disabled="!target" :aria-label="words(target)" :title="words(target)" @click="emit('toggle', target!.key)"><Icon name="expand" /></button>
        <button v-if="mapping && !mapping.shown" class="icon" :aria-label="`Show the Mapping column of ${name}`" title="Show the Mapping column" @click="emit('mapping', true)"><Icon name="table" /></button>
        <div v-if="mapping?.shown" class="heading" :style="{ width: `calc(${mapping.width + 54}px + var(--bar))` }">
          <SplitHandle :model-value="width" :label="`Boundary between the fields and the mapping of ${name}`" :min="220" :max="width + mapping.width - 120" @update:model-value="emit('divide', $event)" />
          <strong>Mapping</strong>
          <button class="icon" :aria-label="`Hide the Mapping column of ${name}`" title="Hide the Mapping column" @click="emit('mapping', false)"><Icon name="close" /></button>
        </div>
      </template>
      <template #cell="{ node, active }">
        <template v-for="c in [cellOf(node)]" :key="node.key">
          <button v-if="c && (c.relations.length || c.title)" class="text" :class="{ quiet: c.quiet }" :tabindex="active ? 0 : -1" :title="c.text" @click.stop="emit('cell', node, c, $event.currentTarget as HTMLElement)"><CellText :cell="c" /></button>
          <span v-else-if="c" class="text quiet" :title="c.text"><CellText :cell="c" /></span>
        </template>
      </template>
      <template #action="{ node }">
        <span v-if="state(node.key).level" class="level" :class="state(node.key).level" aria-hidden="true">{{ state(node.key).level === 'error' ? '✕' : '!' }}</span>
        <button v-if="node.kind === 'field' && linkWords(node)" class="icon own" tabindex="-1" :aria-label="`Show the mappings of ${node.label}`" :title="linkWords(node)" @click.stop="emit('select', node); emit('card', node, $event.currentTarget as HTMLElement)"><Icon name="link" /></button>
        <button v-if="canOpen(node)" class="icon own" :class="{ on: opened.includes(node.key) }" tabindex="-1" :aria-label="words(node)" :title="words(node)" @click.stop="emit('toggle', node.key)"><Icon name="expand" /></button>
      </template>
    </TreePanel>
  </section>
</template>
<style scoped>
.layer { display: flex; flex-direction: column; height: 100%; min-width: 0; }
header { padding: 6px var(--edge); border-bottom: 1px solid var(--line); background: var(--panel); }
.view header { background: var(--selected); }
.title { display: flex; align-items: center; height: 24px; }
.title h2 { flex: 1; font-size: var(--text-title); }
/* It ends where the rows end, so that its edge is at the edge of the cells. */
.heading { display: flex; align-items: center; gap: 4px; flex: none; margin-left: auto; }
.heading strong { flex: 1; }
.text { display: flex; align-items: center; gap: 7px; flex: 1; min-width: 0; height: 100%; padding: 0 6px 0 8px; border: 0; border-radius: 0; text-align: left; }
.quiet { color: var(--muted); }
/* Quieter than the text, and always in the same place, so that the types before them are in line. */
.own:not(:disabled, :hover, .on) { color: var(--control); }
.layer :deep(.action) { min-width: 24px; justify-content: flex-end; }
button.own.on:not(:disabled) { color: var(--accent); background: var(--selected); }
.level { width: 16px; height: 16px; align-self: center; margin-left: 4px; border: 1px solid; border-radius: 50%; font-size: var(--text-mark); font-weight: var(--strong); line-height: 14px; text-align: center; }
.error { color: var(--error); }
.warning { color: var(--warning); }
</style>
