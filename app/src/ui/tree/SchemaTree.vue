<script setup lang="ts">
// One tree for every place that shows a hierarchy: message parts, schemas and the project explorer.
// All rows have the same height, so only the visible ones are in the page and positions can be calculated.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { rows, type Drag, type Row, type TreeNode } from '../../domain/tree';
import Icon from '../Icon.vue';

/** "info" adds what the tree itself does not know about a row, for screen readers. */
/** With a "cellWidth", every row has one more column of that width, in the slot "cell". */
const { roots, label, filter = '', selected, info, cellWidth, drag } = defineProps<{ drag?: Drag; roots: TreeNode[]; label: string; filter?: string; selected?: string; info?: (node: TreeNode) => { notes: string[]; tone?: string; cell?: string }; cellWidth?: number }>();
const expanded = defineModel<string[]>('expanded', { required: true });
const emit = defineEmits<{ select: [node: TreeNode]; menu: [node: TreeNode, row: HTMLElement]; matches: [count: number] }>();

const ROW = 28, SPARE = 8;
const box = ref<HTMLElement>(), top = ref(0), height = ref(600), bar = ref(0), current = ref(selected);
watch(() => selected, key => { if (key) current.value = key; });
const open = computed(() => new Set(expanded.value));
const found = computed(() => rows(roots, open.value, filter));
const list = computed(() => found.value.rows);
watch(() => found.value.matches, n => emit('matches', n), { immediate: true });

/** The row that Tab goes to. If the last one is gone, its nearest visible parent, or else the first row. */
const active = computed(() => {
  for (let key = current.value ?? ''; key; key = key.slice(0, Math.max(0, key.lastIndexOf('/')))) {
    const i = list.value.findIndex(r => r.node.key === key);
    if (i >= 0) return i;
  }
  return 0;
});
const shown = computed(() => {
  const from = Math.max(0, Math.floor(top.value / ROW) - SPARE), to = Math.ceil((top.value + height.value) / ROW) + SPARE;
  // The active row stays in the page when it is scrolled away; otherwise the keyboard focus would be lost.
  return list.value.map((row, i) => ({ row, i })).filter(({ i }) => (i >= from && i < to) || i === active.value);
});

const observer = new ResizeObserver(([e]) => { height.value = e.contentRect.height; bar.value = box.value!.offsetWidth - box.value!.clientWidth; });
onMounted(() => observer.observe(box.value!));
onBeforeUnmount(() => observer.disconnect());

function toggle(row: Row, to = !row.expanded) {
  // During a search the tree is as open as the matches need.
  if (row.expanded === undefined || filter) return;
  expanded.value = to ? [...new Set([...expanded.value, row.node.key])] : expanded.value.filter(k => k !== row.node.key);
}
async function go(i: number) {
  const row = list.value[i];
  if (!row) return;
  current.value = row.node.key;
  const el = box.value!;
  if (i * ROW < el.scrollTop) el.scrollTop = i * ROW;
  else if ((i + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * ROW - el.clientHeight;
  await nextTick();
  el.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
}
function click(row: Row) {
  current.value = row.node.key;
  emit('select', row.node);
}

const places = computed(() => new Map(list.value.map((r, i) => [r.node.key, i])));
/** Where the first visible one of these rows is, from the top of the tree. A row that is scrolled away is at the edge. */
function place(keys: string[]): { y: number; edge?: 'above' | 'below' } | undefined {
  const i = keys.map(k => places.value.get(k)).find(n => n !== undefined);
  if (i === undefined) return undefined;
  const y = i * ROW + ROW / 2 - top.value;
  return y < 0 ? { y: 3, edge: 'above' } : y > height.value ? { y: height.value - 3, edge: 'below' } : { y };
}
/** The border between two rows that is nearest to a height. */
const border = (y: number) => Math.round((y + top.value) / ROW) * ROW - top.value;
/**
 * Scrolls so that these rows are visible, the first of them near a height. When they do not all fit, the "main" ones
 * are shown, or as many of them as possible. Returns where the first one is then.
 */
function bring(keys: string[], y: number, main = keys): number {
  const at = keys.map(k => places.value.get(k)).filter(i => i !== undefined), el = box.value!;
  if (!at.length) return y;
  const first = Math.min(...at) * ROW, end = (Math.max(...at) + 1) * ROW, h = el.clientHeight;
  if (end - first > h && main.length && main.length < keys.length) return bring(main, y);
  el.scrollTop = end - first > h ? first : Math.min(first, Math.max(end - h, first + ROW / 2 - y));
  return first + ROW / 2 - el.scrollTop;
}
defineExpose({ bar, place, border, bring, box, focusRow: (key: string) => go(places.value.get(key) ?? -1) });

let typed = '', timer = 0;
function find(letter: string) {
  clearTimeout(timer);
  timer = window.setTimeout(() => { typed = ''; }, 700);
  typed += letter.toLowerCase();
  const n = list.value.length, start = active.value + (typed.length === 1 ? 1 : 0);
  for (let k = 0; k < n; k++) if (list.value[(start + k) % n].node.label.toLowerCase().startsWith(typed)) return go((start + k) % n);
}
function key(e: KeyboardEvent) {
  // A button in the row handles these itself.
  if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).closest('button')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const i = active.value, row = list.value[i];
  if (!row) return;
  const page = Math.max(1, Math.floor(height.value / ROW) - 1), last = list.value.length - 1;
  const actions: Record<string, () => unknown> = {
    ArrowDown: () => go(Math.min(last, i + 1)),
    ArrowUp: () => go(Math.max(0, i - 1)),
    PageDown: () => go(Math.min(last, i + page)),
    PageUp: () => go(Math.max(0, i - page)),
    Home: () => go(0),
    End: () => go(last),
    ArrowRight: () => row.expanded === false ? toggle(row, true) : row.expanded && go(i + 1),
    ArrowLeft: () => row.expanded && !filter ? toggle(row, false) : row.parent && go(list.value.findIndex(r => r.node.key === row.parent)),
    Enter: () => click(row),
    ' ': () => click(row),
  };
  const action = actions[e.key] ?? (e.key.length === 1 && /\S/.test(e.key) ? () => find(e.key) : undefined);
  if (!action) return;
  e.preventDefault();
  action();
}
function start(e: DragEvent, node: TreeNode) {
  e.dataTransfer!.effectAllowed = 'copy';
  e.dataTransfer!.setData('text/plain', node.label);
  drag!.start(node);
}
function over(e: DragEvent, node: TreeNode) {
  if (!drag?.over(node)) return;
  e.preventDefault();
  e.dataTransfer!.dropEffect = 'copy';
}
const spoken = ({ node }: Row) => [node.label, cellWidth && node.kind === 'part' ? undefined : node.detail, info?.(node).cell, ...node.notes ?? [], ...info?.(node).notes ?? []].filter(Boolean).join(', ');
const marks = { sensitive: 'S', attribute: '@', oneOf: '1/n', anyOf: '1+/n', entries: '{…}', text: '', required: '' };
</script>

<template>
  <div ref="box" class="tree" :class="{ cells: cellWidth }" :style="{ '--cell': `${cellWidth}px` }" :role="list.length ? 'tree' : 'group'" :aria-label="label" @scroll="top = box!.scrollTop" @keydown="key">
    <div class="space" role="none" :style="{ height: `${list.length * ROW}px` }">
      <div
        v-for="{ row, i } in shown" :key="row.node.key" class="row" :class="[row.node.kind, info?.(row.node).tone, { inner: row.expanded !== undefined }]" role="treeitem"
        :data-key="row.node.key" :tabindex="i === active ? 0 : -1" :aria-level="row.level" :aria-posinset="row.position" :aria-setsize="row.siblings"
        :aria-expanded="row.expanded" :aria-selected="row.node.key === selected" :aria-label="spoken(row)" :title="spoken(row)"
        :style="{ '--level': row.level - 1, top: `${i * ROW}px`, height: `${ROW}px`, paddingLeft: `${4 + (row.level - 1) * 14}px` }"
        :draggable="drag?.can(row.node) || undefined" @dragstart="start($event, row.node)" @dragover="over($event, row.node)" @drop.prevent="drag?.drop(row.node)" @dragend="drag?.end()"
        @focusin="current = row.node.key" @click="click(row)" @dblclick="toggle(row)" @contextmenu="info && ($event.preventDefault(), click(row), emit('menu', row.node, $event.currentTarget as HTMLElement))"
      >
        <span class="twist" :class="{ open: row.expanded }" @click.stop="toggle(row)" @dblclick.stop><Icon v-if="row.expanded !== undefined" name="chevron" /></span>
        <span class="name cut">{{ row.node.label }}</span>{{ ' ' }}
        <span v-if="row.node.badges?.includes('required')" class="must" aria-hidden="true">*</span>
        <template v-for="b in row.node.badges" :key="b"><span v-if="marks[b]" class="mark" :data-mark="marks[b]" aria-hidden="true" /></template>
        <span v-if="row.node.rule" class="mark rule" :data-mark="row.node.rule" aria-hidden="true" />
        <span v-if="row.node.detail && !(cellWidth && row.node.kind === 'part')" class="detail cut">{{ row.node.detail }}</span>{{ ' ' }}
        <span v-if="cellWidth" class="cell"><slot name="cell" :node="row.node" :active="i === active" /></span>
        <span class="action"><slot name="action" :node="row.node" /></span>
      </div>
    </div>
    <p v-if="!list.length" class="muted none">{{ filter ? 'No matches' : 'Nothing to show' }}</p>
  </div>
</template>

<style scoped>
.tree { position: relative; overflow: hidden auto; flex: 1; min-height: 0; }
.space { position: relative; }
/* What fills a field has its own surface beside the schema, down to the end of the tree. */
.cells { background: linear-gradient(to left, var(--logic) calc(var(--cell) + 59px), var(--line) 0 calc(var(--cell) + 60px), transparent 0); }
.row { position: absolute; left: 0; right: 0; display: flex; align-items: center; gap: 4px; padding-right: 8px; cursor: default; user-select: none; }
/* A line for each level that the row is inside of. */
.row::before { content: ''; position: absolute; left: 13px; width: calc(var(--level) * 14px); height: 100%; background: repeating-linear-gradient(to right, var(--guide) 0 1px, transparent 1px 14px); pointer-events: none; }
.row:hover { background: var(--hover); }
.section:hover { background: linear-gradient(var(--hover), var(--hover)) var(--panel); }
.row[aria-selected='true'] { background: var(--selected); box-shadow: inset 3px 0 var(--accent); }
.section { background: var(--panel); border-top: 1px solid var(--line); }
.section .name, .group .name, .part .name { font-weight: var(--strong); }
.field.inner .name { font-weight: var(--medium); }
.related { box-shadow: inset 3px 0 var(--control); }
/* The field that waits for its counterpart, and the one that would take it. */
.row.picked { outline: 2px dashed var(--accent); outline-offset: -2px; }
.row.goal { outline: 2px solid var(--accent); outline-offset: -2px; background: var(--selected); }
.twist { width: 18px; height: 100%; display: inline-flex; align-items: center; justify-content: center; flex: none; color: var(--muted); }
.twist svg { width: 14px; height: 14px; }
.twist:hover { color: var(--text); }
.twist.open svg { transform: rotate(90deg); }
.name { flex: 0 1 auto; }
.action { display: inline-flex; flex: none; margin-left: auto; }
.detail + .action { margin-left: 0; }
.cells .action { width: 48px; justify-content: flex-end; margin-left: 0; }
.cell { display: flex; align-items: center; flex: 0 0 var(--cell); height: 100%; min-width: 0; margin-left: auto; }
.detail + .cell { margin-left: 4px; }
.must { color: var(--muted); flex: none; }
/* Drawn by the style, because the row says the same in words. */
.mark::before { content: attr(data-mark); }
.mark { font-size: var(--text-mark); line-height: 14px; padding: 0 4px; border-radius: 3px; background: var(--active); color: var(--muted); flex: none; }
.rule { max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 0 1 auto; }
.detail { color: var(--muted); font-size: var(--text-small); margin-left: auto; flex: 0 1000 auto; padding-left: 6px; }
.none { padding: var(--edge); }
</style>
