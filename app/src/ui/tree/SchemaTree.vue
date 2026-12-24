<script setup lang="ts">
// One tree for every place that shows a hierarchy: message parts, schemas and the project explorer.
// All rows have the same height, so only the visible ones are in the page and positions can be calculated.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { rows, type Row, type TreeNode } from '../../domain/tree';
import Icon from '../Icon.vue';

const { roots, label, filter = '', selected } = defineProps<{ roots: TreeNode[]; label: string; filter?: string; selected?: string }>();
const expanded = defineModel<string[]>('expanded', { required: true });
const emit = defineEmits<{ select: [node: TreeNode]; matches: [count: number] }>();

const ROW = 28, SPARE = 8;
const box = ref<HTMLElement>(), top = ref(0), height = ref(600), current = ref(selected);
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

const observer = new ResizeObserver(([e]) => { height.value = e.contentRect.height; });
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

let typed = '', timer = 0;
function find(letter: string) {
  clearTimeout(timer);
  timer = window.setTimeout(() => { typed = ''; }, 700);
  typed += letter.toLowerCase();
  const n = list.value.length, start = active.value + (typed.length === 1 ? 1 : 0);
  for (let k = 0; k < n; k++) if (list.value[(start + k) % n].node.label.toLowerCase().startsWith(typed)) return go((start + k) % n);
}
function key(e: KeyboardEvent) {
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
const spoken = ({ node }: Row) => [node.label, node.detail, ...node.notes ?? []].filter(Boolean).join(', ');
const marks = { sensitive: 'S', attribute: '@', oneOf: '1/n', text: '', required: '' };
</script>

<template>
  <div ref="box" class="tree" role="tree" :aria-label="label" @scroll="top = box!.scrollTop" @keydown="key">
    <div class="space" role="none" :style="{ height: `${list.length * ROW}px` }">
      <div
        v-for="{ row, i } in shown" :key="row.node.key" class="row" :class="row.node.kind" role="treeitem"
        :data-key="row.node.key" :tabindex="i === active ? 0 : -1" :aria-level="row.level" :aria-posinset="row.position" :aria-setsize="row.siblings"
        :aria-expanded="row.expanded" :aria-selected="row.node.key === selected" :aria-label="spoken(row)" :title="spoken(row)"
        :style="{ top: `${i * ROW}px`, height: `${ROW}px`, paddingLeft: `${4 + (row.level - 1) * 14}px` }"
        @click="click(row)" @dblclick="toggle(row)"
      >
        <span class="twist" :class="{ open: row.expanded }" @click.stop="toggle(row)" @dblclick.stop><Icon v-if="row.expanded !== undefined" name="chevron" /></span>
        <span class="name cut">{{ row.node.label }}</span>{{ ' ' }}
        <span v-if="row.node.badges?.includes('required')" class="must" aria-hidden="true">*</span>
        <template v-for="b in row.node.badges" :key="b"><span v-if="marks[b]" class="mark" aria-hidden="true">{{ marks[b] }}</span></template>
        <span v-if="row.node.detail" class="detail cut">{{ row.node.detail }}</span>
        <span class="action"><slot name="action" :node="row.node" /></span>
      </div>
    </div>
    <p v-if="!list.length" class="muted none">{{ filter ? 'No matches' : 'Nothing to show' }}</p>
  </div>
</template>

<style scoped>
.tree { position: relative; overflow: hidden auto; flex: 1; min-height: 0; }
.space { position: relative; }
.row { position: absolute; left: 0; right: 0; display: flex; align-items: center; gap: 4px; padding-right: 8px; cursor: default; user-select: none; }
.row:hover { background: var(--hover); }
.row[aria-selected='true'] { background: var(--selected); box-shadow: inset 3px 0 var(--accent); }
.section, .group { font-weight: 600; background: var(--panel); border-top: 1px solid var(--line); }
.part .name { font-weight: 600; }
.twist { width: 18px; height: 100%; display: inline-flex; align-items: center; justify-content: center; flex: none; color: var(--muted); }
.twist.open svg { transform: rotate(90deg); }
.name { flex: 0 1 auto; }
.action { display: inline-flex; flex: none; margin-left: auto; }
.detail + .action { margin-left: 0; }
.must { color: var(--muted); flex: none; }
.mark { font-size: 10px; line-height: 14px; padding: 0 3px; border: 1px solid var(--control); border-radius: 3px; color: var(--muted); flex: none; }
.detail { color: var(--muted); font-size: 12px; font-weight: 400; margin-left: auto; flex: 0 1000 auto; padding-left: 6px; }
.none { padding: 10px; }
</style>
