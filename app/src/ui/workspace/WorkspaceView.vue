<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, useTemplateRef, watch } from 'vue';
import { branchesOf, mappingCells, mappingText, signOf, type Cell } from '../../domain/cells';
import { linesOf, linesOfRow, locate, markers, relationsOfRow, route, within, type Point, type Relation } from '../../domain/connections';
import { added, connect, goalOf, remove, type Place, type Plan } from '../../domain/edit';
import { describe, findingText } from '../../domain/describe';
import type { Finding } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { find as findFile, folderOf, mappingsOf } from '../../domain/project';
import type { Operand } from '../../domain/formats';
import { conditionAt, conditionsAround, removeCondition, writeCondition, type ConditionAt, type ConditionDraft } from '../../domain/conditionEdit';
import { accept, acceptedOf, acceptNoMore, fillAgain, readAs, ruleAt, severalAt, writeRule, type Draft, type Reading, type RuleAt, type Written } from '../../domain/ruleEdit';
import { removeValue, valueAt, valueGroups, writeValue, type ValueGroup } from '../../domain/valueEdit';
import { addInput, inputsOf, removeInput, renameInput, type Bound } from '../../domain/inputEdit';
import { aboutMapping, removeMapping, setMapping, setMappingFile, setSchema } from '../../domain/mappingEdit';
import type { MappingCard, MappingChange } from './AboutMapping.vue';
import { definitionOptions, typedOf } from '../integration/options';
import type { InputChange } from './InputList.vue';
import { columns, firstExpanded, type Column } from '../../domain/workspace';
import type { Drag, TreeNode } from '../../domain/tree';
import { provideLocked, useSession, type Doc, type Mode } from '../session';
import Icon from '../Icon.vue';
import SplitHandle from '../SplitHandle.vue';
import ConnectionLines, { type DrawnLine } from './ConnectionLines.vue';
import LayerColumn, { type RowState } from './LayerColumn.vue';
import OperationCard, { type FieldName } from './OperationCard.vue';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), { layout } = session, view = session.view(doc.id), locked = provideLocked(session, doc);
const root = useTemplateRef('root'), box = useTemplateRef('box'), card = useTemplateRef('card');
const WIDTH = { min: 300, max: 420 }, MIN = 220, GAP = 56, MIN_GAP = 44, MAPPING = { start: 280, max: 520, min: 120 };

const workspace = computed(() => session.workspaceOf(doc) ?? { layers: [] });
const shown = computed(() => columns(workspace.value, view.opened, view.hidden));
watch(shown, list => { for (const c of list) view.expanded[c.id] ??= firstExpanded(c.roots); }, { immediate: true });

const heading = computed(() => {
  const m = session.mappingOf(doc);
  return m ? { kind: 'Mapping definition', version: m.doc.version, about: m.mapping.description } : { kind: 'Integration', version: session.unitOf(doc)?.integration?.doc.version, about: session.unitOf(doc)?.integration?.doc.description };
});

/** The message parts that a mapping definition fills, to go back to them. */
const uses = computed(() => session.partsFilledBy(doc));

// ---- what is related to what ----
const relations = computed(() => session.relationsOfDoc(doc)), names = computed(() => session.namesOf(doc));
const every = computed(() => columns(workspace.value, []));
const parts = computed(() => every.value.flatMap(c => Object.keys(c.parts)));
const marks = computed(() => markers(session.resultOf(doc)?.findings ?? [], relations.value, parts.value));
/** A condition is one operation, however many branches it has. */
const conditionOf = (list: Relation[]) => list.length > 1 ? branchesOf(list, find.value, names.value) : undefined;
const counts = computed(() => {
  const filled = new Map<string, number>(), read = new Map<string, number>(), add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const [target, list] of Map.groupBy(relations.value, r => r.target)) filled.set(target, conditionOf(list) ? 1 : list.length);
  for (const r of relations.value) for (const k of new Set(r.sources.map(s => s.key))) add(read, k);
  return { filled, read };
});
const row = computed(() => view.selected && 'key' in view.selected ? view.selected : undefined);
const chosen = computed(() => view.selected && 'relation' in view.selected ? view.selected.relation : undefined);
const ofRow = (columnId: string, key: string) => { const c = shown.value.find(x => x.id === columnId); return c ? relationsOfRow(relations.value, c, key) : []; };
const related = computed(() => chosen.value ? relations.value.filter(r => r.id === chosen.value) : row.value ? ofRow(row.value.column, row.value.key) : undefined);
const relatedLines = computed(() => {
  const c = row.value && shown.value.find(x => x.id === row.value!.column);
  return c ? linesOfRow(relations.value, c, row.value!.key) : related.value && linesOf(related.value);
});
const relatedIds = computed(() => relatedLines.value && new Set(relatedLines.value.map(l => l.id)));
const relatedKeys = computed(() => new Set([...chosen.value ? related.value!.map(r => r.target) : [], ...relatedLines.value?.flatMap(l => [l.from, l.to]) ?? []]));
const state = (key: string): RowState => ({ filled: counts.value.filled.get(key) ?? 0, read: counts.value.read.get(key) ?? 0, level: marks.value.levels.get(key), related: relatedKeys.value.has(key), mark: key === picked.value ? 'picked' : key === goal.value && !('refused' in verdict(key)) ? 'goal' : undefined });

const filled = computed(() => session.filledOf(doc, relations.value, names.value)), find = computed(() => filled.value.find);
const cell = computed(() => mappingCells(filled.value));

const partNames = computed(() => new Map(workspace.value.layers.flatMap(l => l.contexts.flatMap(c => c.sections.flatMap(s => s.parts.map(p => [p.id, { label: p.label, place: [l.title, s.label, p.label].filter(Boolean).join(' · ') }] as const))))));
function fieldName(key: string): FieldName {
  const part = parts.value.find(p => within(key, p)) ?? key, p = partNames.value.get(part);
  const path = key.slice(part.length + 1).split('/').filter(Boolean).map(id => names.value.get(id) ?? id).join(' / ');
  return path ? { field: path, place: p?.place ?? part } : { field: p?.label ?? part, place: p?.place ?? '' };
}

// ---- drawing ----
type Layer = InstanceType<typeof LayerColumn>;
const layers = shallowReactive(new Map<string, Layer>());
const keep = (id: string, el: unknown) => { if (el) { if (layers.get(id) !== el) layers.set(id, el as Layer); } else layers.delete(id); };
const area = ref({ top: 0, height: 0, width: 0 });
const measure = () => {
  const tree = layers.get(shown.value[0]?.id)?.box(), width = box.value?.clientWidth ?? 0;
  area.value = tree && box.value ? { top: tree.getBoundingClientRect().top - box.value.getBoundingClientRect().top, height: tree.clientHeight, width } : { ...area.value, width };
};
const observer = new ResizeObserver(measure);
onMounted(() => { observer.observe(box.value!); measure(); });
onBeforeUnmount(() => observer.disconnect());
watch(() => layers.size, () => nextTick(measure));

// The Mapping column belongs to the layers that something fills. At first it is shown where a mapping does that; a part
// that is only passed on already says so.
const receives = (c: Column) => relations.value.some(r => c.parts[r.part]);
const standard = (c: Column) => relations.value.some(r => c.parts[r.part] && r.kind !== 'unchanged');
const mappingOf = (c: Column) => receives(c) ? { shown: view.mapping[c.id]?.shown ?? standard(c), width: view.mapping[c.id]?.width ?? automatic.value.mapping } : undefined;
const cellWidth = (c: Column) => { const m = mappingOf(c); return m?.shown ? m.width : 0; };
const fieldsWidth = (c: Column) => view.widths[c.id] ?? automatic.value.fields;
/** The outer edge moves the Mapping column first; the fields keep their width as long as possible. */
function resize(c: Column, total: number) {
  const m = cellWidth(c) ? Math.max(MAPPING.min, total - fieldsWidth(c)) : 0;
  if (m) view.mapping[c.id] = { ...view.mapping[c.id], width: m };
  if (!m || total - m !== fieldsWidth(c)) view.widths[c.id] = total - m;
}
function divide(c: Column, fields: number) {
  const total = widthOf(c);
  view.widths[c.id] = fields;
  view.mapping[c.id] = { ...view.mapping[c.id], width: total - fields };
}
// Columns that nobody resized share the free width of the window. It depends only on the number of layers, so that
// opening, hiding or resizing one column does not change the others.
const automatic = computed(() => {
  const n = workspace.value.layers.length || 1;
  const free = area.value.width - GAP * (n - 1) - 10, filled = every.value.filter(standard).length, limit = (x: number, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(x)));
  // Descriptions need the width more than fields do.
  const mapping = limit((free - n * (WIDTH.min + 40)) / (filled || 1), MAPPING.start, MAPPING.max);
  return { mapping, fields: limit((free - filled * mapping) / n, WIDTH.min, WIDTH.max) };
});
const widthOf = (c: Column) => fieldsWidth(c) + cellWidth(c);
const gapAfter = (c: Column) => c === shown.value.at(-1) ? tail.value : Math.max(MIN_GAP, view.gaps[c.id] ?? GAP);
const edges = computed(() => {
  let left = 0;
  return shown.value.map(c => { const e = { left, right: left + widthOf(c) }; left = e.right + gapAfter(c); return e; });
});
/** The column of a field. A part that is open in its own column is connected there. */
function columnOf(key: string) {
  const part = parts.value.find(p => within(key, p));
  if (!part) return undefined;
  const all = shown.value.map((c, column) => ({ c, column, part })).filter(x => x.c.parts[part]);
  return all.find(x => x.c.view) ?? all[0];
}
function point(key: string): Point | undefined {
  const found = columnOf(key);
  if (!found) return undefined;
  const { c, column, part } = found;
  // From the field itself outwards, to the first row that is visible.
  const chain: string[] = [];
  for (let k = key; k.length > part.length; k = k.slice(0, k.lastIndexOf('/'))) chain.push(k);
  const at = layers.get(c.id)?.place([...chain, ...c.parts[part]]) ?? (c.view && key === part ? { y: 3 } : undefined);
  return at && { column, ...at };
}
const allLines = computed(() => linesOf(relations.value));
/** After the last column, space is needed only for lines that come back to it. */
const tail = computed(() => allLines.value.some(l => { const at = columnOf(l.from)?.column; return at === shown.value.length - 1 && at === columnOf(l.to)?.column; }) ? 48 : 10);
/** Lines go behind a column between two rows. Those to different targets keep a small distance. */
const targets = computed(() => new Map([...new Set(allLines.value.map(l => l.to))].map((t, i) => [t, (i % 3 - 1) * 3])));
const passAt = (target: string) => (column: number, y: number) => Math.max(3, Math.min(area.value.height - 3, (layers.get(shown.value[column].id)?.border(y) ?? y) + (targets.value.get(target) ?? 0)));
const lines = computed((): DrawnLine[] => {
  const mode = layout.connections;
  if (mode === 'hide') return [];
  const drawn = allLines.value.flatMap(l => {
    const mine = relatedIds.value?.has(l.id);
    if (mode === 'focus' && !mine) return [];
    const from = point(l.from), to = point(l.to);
    // A line between two fields that are both scrolled away says nothing, unless it was asked for.
    if (!from || !to || (from.edge && to.edge && !mine)) return [];
    const left = to.column < from.column, a = edges.value[from.column], b = edges.value[to.column];
    const ends = [{ ...from, x: left ? a.left - 4 : a.right + 4 }, { ...to, x: from.column === to.column || left ? b.right + 4 : b.left - 4 }];
    return [{ ...l, path: route(from, to, edges.value, passAt(l.to)), ends }];
  });
  // Related lines are drawn last, on top of the others.
  return drawn.sort((x, y) => Number(relatedIds.value?.has(x.id) ?? 0) - Number(relatedIds.value?.has(y.id) ?? 0));
});

// ---- which operation is selected ----
function titleOf(r: Relation) {
  const unit = session.unitOf(doc), m = unit && mappingsOf(unit).find(x => x.mapping.id === r.mapping);
  return r.kind === 'unchanged' ? 'Passed on unchanged' : m && describe(r.operations, m.mapping, m.doc.mappings, names.value)?.title || r.operations.at(-1)!;
}
const shortName = (key: string) => fieldName(key).field.split(' / ').at(-1);
function sentence(r: Relation) {
  const [first, ...more] = r.sources.filter(s => s.role === 'value');
  return `${titleOf(r)}${first ? `: ${shortName(first.key)}${more.length ? ` and ${more.length} more` : ''}` : ''} → ${shortName(r.target)}`;
}
const describeList = (list: Relation[], key: string) => list.length === 1 ? sentence(list[0]) : conditionOf(list) ? `Condition → ${shortName(list[0].target)}` : `${fieldName(key).field}: ${list.length} mappings`;
const selection = computed(() => {
  const list = related.value;
  if (!list?.length) return undefined;
  return describeList(list, row.value?.key ?? list[0].target);
});
/** A small button where the lines of a selected operation meet its target. A selection with many operations has none. */
const nodes = computed(() => {
  if (layout.connections === 'hide') return [];
  const groups = Map.groupBy(related.value ?? [], r => r.target);
  if (groups.size > 8) return [];
  return [...groups].flatMap(([target, list]) => {
    const p = point(target), source = list[0].sources[0], from = source && columnOf(source.key)?.column;
    if (!p || (p.edge && !chosen.value)) return [];
    const e = edges.value[p.column], before = from === undefined ? p.column > 0 : from < p.column;
    const text = describeList(list, target);
    return [{ target, list, text, icon: list.length === 1 ? signOf(list[0], find.value, names.value) : undefined, sign: list.length === 1 ? '' : conditionOf(list) ? 'if' : String(list.length), x: before ? e.left - 34 : e.right + 10, y: Math.max(12, Math.min(area.value.height - 12, p.y)) }];
  });
});

// ---- selection and the card ----
const open = ref<{ at: { x: number; y: number; right?: number }; subject?: string; from?: { column: string; key: string }; back?: HTMLElement; list?: Relation[]; note?: { title: string; text: string }; /** Lists the named values. */ values?: boolean; /** Is about the mapping itself. */ self?: boolean; /** The rule inside, from whose card this one was opened. */ inner?: { relation: string; open: unknown } }>(), large = ref(false);
const cardRelations = computed(() => open.value?.list ?? (open.value?.from ? ofRow(open.value.from.column, open.value.from.key) : relations.value));
/** To the right of a place or, without room there, to the left of it, so that the card does not cover it. */
function beside(left: number, right: number, y: number, width = 400) {
  const r = root.value!.getBoundingClientRect(), x = right - r.left + 12;
  // On the left, the right edge stays where it is when the card becomes wider.
  const fits = x + width + 8 <= r.width, before = left - r.left - width - 12;
  return { x: Math.max(8, fits ? x : before), ...!fits && left - r.left > 480 && { right: r.width - (left - r.left - 12) }, y: Math.max(42, Math.min(y - r.top, r.height * 0.45, r.height - 380)) };
}
/** The form in the card that something was written in, as long as it is there. */
let touched: Element | null | undefined;
const touch = () => { touched = root.value!.querySelector('[role="dialog"] form'); };
const unwritten = () => Boolean(touched?.isConnected);
/** Asks before something else takes the place of a form that is being filled in. */
async function leave(): Promise<boolean> {
  if (!unwritten()) return true;
  const from = place.value;
  if (await session.ask('What you wrote in the open form is not in the file yet.', 'Discard it') === undefined || place.value !== from) return false;
  open.value = undefined;
  await nextTick();
  return true;
}
function select(c: Column, n: TreeNode) {
  if (asking.value) return void answer(n);
  if (picked.value) return void finish(n);
  message.value = '';
  view.selected = { column: c.id, key: n.key };
  // A form that is being filled in stays.
  if (open.value && !large.value && !writing.value && !unwritten()) open.value = undefined;
}
async function showOf(c: Column, n: TreeNode, el: HTMLElement) {
  if (asking.value) return void answer(n);
  if (!await leave()) return;
  const r = el.closest('[data-column]')!.getBoundingClientRect(), y = el.getBoundingClientRect().top, found = ofRow(c.id, n.key);
  view.selected = found.length === 1 ? { relation: found[0].id } : { column: c.id, key: n.key };
  open.value = { at: beside(r.left, r.right, y), subject: n.label, from: { column: c.id, key: n.key } };
  nextTick(() => card.value?.focus());
}
/** Selects the operation of a line. Its card opens from the button on the line. */
async function choose(id: string) {
  if (asking.value || !await leave()) return;
  view.selected = { relation: id };
  if (!large.value) open.value = undefined;
  await nextTick();
  root.value!.querySelector<HTMLElement>('.node')?.focus({ preventScroll: true });
}
/** A cell of the Mapping column: its operation, a choice between several, or the full text. */
async function showCell(c: Column, n: TreeNode, { relations: list, text, title }: Cell, el: HTMLElement) {
  if (asking.value) return void answer(n);
  if (!await leave()) return;
  const r = el.closest('[data-column]')!.getBoundingClientRect(), y = el.getBoundingClientRect().top;
  if (list.length === 1) return showRelation(list[0].id, r.left, r.right, y, el);
  view.selected = { column: c.id, key: n.key };
  open.value = { at: beside(r.left, r.right, y), subject: n.label, from: view.selected, list, back: el, ...!list.length && { note: { title: `${title}: ${n.label}`, text } } };
  nextTick(() => card.value?.focus());
}
const textOf = (r: Relation) => mappingText([r], find.value, names.value, '…');
async function showList(list: Relation[], el: HTMLElement) {
  if (asking.value || !await leave()) return;
  const r = el.getBoundingClientRect(), at = whereIs(list[0].target);
  // Beside the column of the target, so that the field stays visible.
  const column = at && el.classList.contains('node') ? box.value!.querySelector(`[data-column="${CSS.escape(at.column)}"]`)!.getBoundingClientRect() : r;
  const left = Math.min(r.left, column.left), right = Math.max(r.right, column.right);
  if (list.length === 1) return showRelation(list[0].id, left, right, r.top, el);
  if (!at) return;
  view.selected = at;
  open.value = { at: beside(left, right, r.top), subject: fieldName(at.key).field, from: at };
  nextTick(() => card.value?.focus());
}
async function showSelected(el: HTMLElement) {
  if (!await leave()) return;
  if (related.value!.length === 1) return showList(related.value!, el);
  const r = el.getBoundingClientRect();
  open.value = { at: beside(r.left, r.left, r.bottom + 6), subject: fieldName(row.value!.key).field, from: row.value };
  nextTick(() => card.value?.focus());
}
function showRelation(id: string, left: number, right: number, y: number, back?: HTMLElement) {
  view.selected = { relation: id };
  open.value = { at: beside(left, right, y), back };
  nextTick(() => card.value?.focus());
}
const chooseInCard = (id?: string) => { view.selected = id ? { relation: id } : open.value?.from; };
/** The rule of an operation around the one that is shown, if it is a rule of its own here. */
function outerOf(id: string): Relation | undefined {
  const r = opened.value, way = r?.operations.slice(0, r.operations.indexOf(id) + 1).join();
  return way ? relations.value.find(x => x.part === r!.part && x.operations.join() === way) : undefined;
}
function showOuter(r: Relation) {
  const { at, back } = open.value!, inner = { relation: chosen.value!, open: open.value };
  view.selected = { relation: r.id };
  open.value = { at, back, inner };
  nextTick(() => card.value?.focus());
}
function showInner() {
  const { relation, open: before } = open.value!.inner!;
  if (!relations.value.some(r => r.id === relation)) return closeCard();
  view.selected = { relation };
  open.value = before as typeof open.value;
  nextTick(() => card.value?.focus());
}
function closeCard() {
  const back = open.value?.back;
  if (back) {
    // The operation stays selected.
    open.value = undefined;
    large.value = false;
    nextTick(() => (back.isConnected ? back : root.value!.querySelector<HTMLElement>('.node, .selection'))?.focus({ preventScroll: true }));
    return;
  }
  const from = open.value?.from ?? (chosen.value && whereIs(relations.value.find(r => r.id === chosen.value)?.target ?? ''));
  open.value = undefined;
  large.value = false;
  // Back to where the card was opened, or to the field that the operation fills.
  if (from) { view.selected = from; layers.get(from.column)?.reveal(from.key, []); }
}
watch(relations, all => { if (chosen.value && !all.some(r => r.id === chosen.value)) { view.selected = undefined; open.value = undefined; } });

// ---- making and removing mappings ----
/** The first of the two fields. Which one is the source follows from where they are. */
const picked = ref<string>(), goal = ref<string>(), message = ref('');
const place = computed((): Place | undefined => { const unit = session.unitOf(doc); return unit && { project: session.project.value!, unit, mapping: doc.kind === 'mapping' ? doc.mapping : undefined }; });
let asked: { key: string; place?: Place; plan: Plan } | undefined;
/** Whether the picked field and this one can be connected, as far as that is known quickly. */
function verdict(key: string): Plan {
  const id = `${picked.value} ${key}`;
  if (asked?.key !== id || asked.place !== place.value) asked = { key: id, place: place.value, plan: connect(place.value!, picked.value!, key, false) };
  return asked.plan;
}
const hint = computed(() => {
  if (asking.value) return message.value || 'Choose the field that is read';
  if (!picked.value) return message.value;
  const name = shortName(picked.value);
  if (!goal.value || goal.value === picked.value) return `Choose the field to connect with ${name}`;
  const plan = verdict(goal.value);
  return 'refused' in plan ? plan.refused : `Connect ${name} and ${shortName(goal.value)}`;
});
/** The selected field or message part in its schema: the file, the definition or field, and the way to it. */
const inSchema = computed(() => {
  const key = row.value?.key, part = key && workspace.value.layers.flatMap(l => l.contexts.flatMap(c => c.sections.flatMap(s => s.parts))).find(p => within(key, p.id)), m = session.mappingOf(doc), unit = session.unitOf(doc);
  const ref = part && part.schema && (m ? m.mapping.schemas : unit?.integration?.doc.schemas)?.find(s => s.document === part.schema!.document), file = ref && findFile(ref, m ? folderOf(m.path) : unit!.folder, session.project.value!.schemas)[0];
  if (!file || asking.value) return undefined;
  const { definition } = part.schema!, path = key!.slice(part.id.length + 1);
  return { path: file.path, id: path.split('/').at(-1) || definition, field: path ? `${definition}/${path}` : undefined };
});
const mappable = computed(() => !asking.value && !locked.value && row.value && place.value && parts.value.some(p => within(row.value!.key, p) && row.value!.key !== p) ? row.value : undefined);
function pick() {
  const { column, key } = mappable.value!;
  message.value = '';
  picked.value = key;
  // The keyboard goes on in the tree.
  layers.get(column)?.reveal(key, []);
}
function cancel() {
  if (asking.value) { asking.value = undefined; nextTick(() => card.value?.focus()); }
  picked.value = goal.value = undefined; message.value = '';
}
async function finish(node: TreeNode) {
  const first = picked.value!;
  cancel();
  if (node.key === first) return;
  if (node.kind !== 'field') { message.value = 'Choose a field, not a whole part'; return; }
  const from = place.value!, plan = connect(from, first, node.key);
  if ('refused' in plan) { message.value = plan.refused; return; }
  let [chosenWay] = plan.options;
  if (plan.options.length > 1) {
    const name = await session.ask('This value can be read in several ways. Which one is meant?', ...plan.options.map(o => o.name)), found = plan.options.find(o => o.name === name);
    if (!found || place.value !== from) return;
    chosenWay = found;
  }
  const { edit } = chosenWay, { warnings } = added(from, edit);
  if (!await session.apply(doc, edit)) return;
  // A reused mapping can fill several parts; the one that was chosen is shown.
  const made = relations.value.filter(r => r.operations.at(-1) === edit.operation), mine = made.find(r => r.target === node.key || r.target === first) ?? made[0];
  if (mine) view.selected = { relation: mine.id };
  message.value = warnings.length ? `Added, with a warning: ${findingText(warnings[0], names.value)}` : '';
}
const drag: Drag = {
  can: n => n.kind === 'field' && Boolean(place.value) && !locked.value && !writing.value,
  start: n => { cancel(); if (!large.value && !unwritten()) open.value = undefined; picked.value = n.key; },
  over: n => {
    if (!picked.value || n.kind !== 'field') { goal.value = undefined; return false; }
    goal.value = n.key;
    return n.key !== picked.value && !('refused' in verdict(n.key));
  },
  drop: n => { if (picked.value) finish(n); },
  // The reason stays when nothing could be done.
  end: () => { if (!picked.value) return; const plan = goal.value && goal.value !== picked.value ? verdict(goal.value) : undefined; cancel(); if (plan && 'refused' in plan) message.value = plan.refused; },
};
const removal = computed(() => { const r = open.value && relations.value.find(x => x.id === chosen.value); return r && place.value ? remove(place.value, r, titleOf(r)) : undefined; });
async function removeChosen() {
  const r = removal.value, target = relations.value.find(x => x.id === chosen.value)?.target;
  if (!r || !('edit' in r) || !target || !await session.apply(doc, { ...r.edit, label: `removing ${shortName(target)}` })) return;
  large.value = false;
  open.value = undefined;
  await goTo(target);
}

// ---- writing rules ----
/** The rule that is being written in the open card. */
const rule = shallowRef<RuleAt>(), condition = shallowRef<ConditionAt>(), writing = computed(() => rule.value ?? condition.value);
let formCard: typeof open.value;
watch(open, o => { if (writing.value && o !== formCard) { rule.value = condition.value = undefined; asking.value = undefined; } }, { flush: 'sync' });
const opened = computed(() => open.value && relations.value.find(x => x.id === chosen.value));
const editable = computed(() => opened.value && place.value && !writing.value ? ruleAt(place.value, opened.value.target, opened.value) : undefined);
const accepted = computed(() => opened.value && place.value && acceptedOf(place.value, opened.value));
const writable = computed(() => mappable.value && !counts.value.filled.has(mappable.value.key) && typeof goalOf(place.value!, mappable.value.key) !== 'string' ? mappable.value : undefined);
/** The change that takes away the entry of a field that is left out, when its card is open. */
const left = computed(() => open.value?.note && open.value.from && place.value ? fillAgain(place.value, open.value.from.key, shortName(open.value.from.key)!) : undefined);
/** An object, a list with a loop or the whole output, in which fields can still be filled. */
const several = computed(() => {
  if (writable.value || asking.value || !row.value || !place.value || !parts.value.some(p => within(row.value!.key, p) && p.split(':')[0] !== 'input')) return undefined;
  const r = severalAt(place.value, row.value.key);
  return 'refused' in r ? undefined : row.value;
});
async function startRule(at?: { column: string; key: string }, inside = false) {
  const { column, key } = at ?? writable.value ?? open.value!.from!;
  if (!await leave()) return;
  const r = (inside ? severalAt : ruleAt)(place.value!, key);
  if ('refused' in r) { message.value = r.refused; return; }
  message.value = '';
  const c = box.value!.querySelector(`[data-column="${CSS.escape(column)}"]`)!.getBoundingClientRect(), y = point(key)?.y ?? 0;
  open.value = { at: beside(c.left, c.right, box.value!.getBoundingClientRect().top + area.value.top + y - 12, 460), subject: shortName(key), from: { column, key } };
  formCard = open.value;
  rule.value = r;
}
// Undo, or a change in another tab, can happen while the form is open. It then offers what is there now.
watch(place, now => {
  const at = rule.value;
  if (!at || !now) return;
  const next = at.value ? valueAt(now, { key: at.key, ...at.value }, at.value.was) : at.several ? severalAt(now, at.key) : ruleAt(now, at.key, at.operation === undefined ? undefined : opened.value);
  if (!('refused' in next) && next.operation === at.operation) rule.value = next;
});
function changeRule() {
  if (!opened.value) return startRule();
  const r = editable.value;
  if (!r || 'refused' in r) return;
  formCard = open.value;
  rule.value = r;
}
function cancelRule() {
  const again = rule.value?.operation ?? rule.value?.value ?? condition.value;
  rule.value = condition.value = undefined;
  if (again) nextTick(() => card.value?.focus()); else closeCard();
}
const write = (d: Draft) => rule.value!.value ? finishValue(writeValue(place.value!, rule.value!, d)) : finishForm(rule.value!.key, writeRule(place.value!, rule.value!, d));
async function writeTest(d: ConditionDraft): Promise<string | undefined> {
  const from = place.value!, { key } = condition.value!, w = writeCondition(from, condition.value!, d);
  if (!('refused' in w) && w.question && (!await session.ask(w.question, w.question.answer) || place.value !== from)) return 'Nothing was changed';
  return finishForm(key, w);
}
async function finishForm(key: string, w: Written): Promise<string | undefined> {
  const from = place.value!;
  if ('refused' in w) return w.refused;
  if (w.edit.text !== from.project.files.get(w.edit.path)?.text && !await session.apply(doc, w.edit)) return 'Nothing was changed';
  large.value = false;
  rule.value = condition.value = open.value = undefined;
  await goTo(key);
  message.value = w.warnings.length ? `Written, with a warning: ${findingText(w.warnings[0], names.value)}` : '';
  return undefined;
}
// ---- named values ----
const values = computed(() => open.value?.values && place.value ? valueGroups(place.value) : undefined);
const named = computed(() => Boolean(place.value && valueGroups(place.value).length));
async function showValues(el: HTMLElement) {
  if (!await leave()) return;
  const r = el.getBoundingClientRect();
  message.value = '';
  open.value = { at: beside(r.left, r.left, r.bottom + 6, 460), back: el, list: [], values: true };
  nextTick(() => card.value?.focus());
}
function startValue(g: ValueGroup, name?: string) {
  const r = valueAt(place.value!, g, name);
  if ('refused' in r) { message.value = r.refused; return; }
  message.value = '';
  formCard = open.value;
  rule.value = r;
}
/** The list stays open, because a value is often followed by another one. */
async function finishValue(w: Written): Promise<string | undefined> {
  const from = place.value!;
  if ('refused' in w) return w.refused;
  if (w.edit.text !== from.project.files.get(w.edit.path)?.text && !await session.apply(doc, w.edit)) return 'Nothing was changed';
  rule.value = undefined;
  message.value = w.warnings.length ? `Written, with a warning: ${findingText(w.warnings[0], names.value)}` : '';
  nextTick(() => card.value?.focus());
  return undefined;
}
// ---- the mapping itself ----
const self = computed((): MappingCard | undefined => {
  const m = open.value?.self ? session.mappingOf(doc) : undefined, p = session.project.value!, about = m && aboutMapping(p, m.path, m.mapping.id);
  return about && { about, inputs: inputsOf(p, m!.path, m!.mapping.id), definitions: definitionOptions(p.schemas), changeInput, change: changeMapping, show: showUse };
});
function showUse(u: Bound) { if (u.part) session.showPart(u.path, u.part); else session.openDoc('mapping', u.path, u.mapping); }
async function changeMapping(c: MappingChange): Promise<string | undefined> {
  const p = session.project.value!, { path, mapping: { id } } = session.mappingOf(doc)!;
  const made = 'set' in c ? setMapping(p, path, id, c.set, c.value) : 'schema' in c ? setSchema(p, path, id, c.schema, c.to) : 'file' in c ? setMappingFile(p, path, c.file, c.value) : removeMapping(p, path, id);
  if ('refused' in made) return made.refused;
  if (!await session.applyFile(doc, made.edit) || !('remove' in c)) return undefined;
  // This document is gone, and the focus with it.
  await nextTick();
  if (document.activeElement === document.body) (document.getElementById(`tab-${session.docs.active}`) ?? document.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]') ?? document.querySelector<HTMLElement>('nav button'))?.focus();
  return undefined;
}
async function showSelf(el: HTMLElement) {
  if (!await leave()) return;
  const r = el.getBoundingClientRect();
  message.value = '';
  open.value = { at: beside(r.left, r.left, r.bottom + 6, 460), back: el, list: [], self: true };
  nextTick(() => card.value?.focus());
}
async function changeInput(c: InputChange): Promise<string | undefined> {
  const p = session.project.value!, { path, mapping: { id } } = session.mappingOf(doc)!;
  const made = 'add' in c ? addInput(p, path, id, { name: c.name, type: typedOf(c.add) }) : 'rename' in c ? renameInput(p, path, id, c.rename, c.name) : removeInput(p, path, id, c.remove);
  return 'refused' in made ? made.refused : await session.applyFile(doc, made.edit) ? undefined : 'Nothing was changed';
}
async function dropValue(g: ValueGroup, name: string) { message.value = await finishValue(removeValue(place.value!, g, name)) ?? message.value; }

const around = computed(() => opened.value && place.value && !writing.value ? conditionsAround(place.value, opened.value) : undefined);
function startCondition(id?: string) {
  const c = conditionAt(place.value!, opened.value!, id);
  if ('refused' in c) { message.value = c.refused; return; }
  formCard = open.value;
  condition.value = c;
}
/** A rule for the cases in which nothing fills the field yet. */
function otherCases() {
  const at = whereIs(opened.value?.target ?? cardRelations.value[0].target);
  if (at) startRule(at);
}
async function uncondition(id: string) {
  const { fields, single } = around.value!.find(a => a.id === id)!, r = opened.value!, from = place.value!, keep = 'Keep the rules, always use them', drop = 'Remove the rules too';
  const answer = await session.ask({ text: single ? 'The condition is removed. What happens to its rules?' : 'The condition is removed with the rules in all its branches. These fields are then not filled by them:', items: fields }, ...single ? [keep] : [], drop);
  if (!answer || place.value !== from) return;
  const w = removeCondition(from, r, id, answer === keep);
  if ('refused' in w) { message.value = w.refused; return; }
  await finishForm(r.target, w);
}
async function fill() {
  const edit = left.value, key = open.value!.from!.key;
  if (!edit || !await session.apply(doc, edit)) return;
  open.value = undefined;
  await goTo(key);
}
/** Something was typed, chosen or added in a form of the card. */
function written(e: Event) { const el = e.target as HTMLElement; if (el.closest('[role="dialog"] form') && (e.type !== 'click' || el.closest('button[type="button"]'))) touch(); }
async function acceptWarning(f: Finding, reason: string): Promise<string | undefined> {
  const w = accept(place.value!, opened.value!, f, reason, shortName(opened.value!.target)!);
  return 'refused' in w ? w.refused : await session.apply(doc, w.edit) ? undefined : 'Nothing was changed';
}
async function unaccept(index: number) {
  const edit = acceptNoMore(place.value!, opened.value!, index, shortName(opened.value!.target)!);
  if (edit) await session.apply(doc, edit);
}
/** A value of the form is being picked in a schema. The card is out of the way until then. */
const asking = shallowRef<{ done: (o: Operand) => void; from: Reading }>();
function ask(done: (o: Operand) => void, from: Reading = writing.value!) {
  message.value = '';
  asking.value = { done, from };
  const at = whereIs(writing.value!.key);
  if (at) layers.get(at.column)?.reveal(at.key, []);
}
async function answer(n: TreeNode) {
  const now = asking.value!, r = n.kind === 'field' ? readAs(place.value!, now.from, n.key) : { refused: 'Choose a field, not a whole part' };
  if ('refused' in r) { message.value = r.refused; return; }
  let [way] = r.options;
  if (r.options.length > 1) {
    const name = await session.ask('This value can be read in several ways. Which one is meant?', ...r.options.map(o => o.name)), found = r.options.find(o => o.name === name);
    if (!found || asking.value !== now) return;
    way = found;
  }
  now.done(way.operand);
  touch();
  cancel();
}

function whereIs(key: string) {
  const part = parts.value.find(p => within(key, p)), all = shown.value.filter(c => part && c.parts[part]);
  const c = all.find(x => x.view && key !== part) ?? all.find(x => !x.view);
  return c && { column: c.id, key };
}
/** The rows that have to be open to show a field. */
function aroundOf(key: string, c: Column) {
  const part = parts.value.find(p => within(key, p))!, around = [...c.parts[part]];
  for (let k = key; k.length > part.length; k = k.slice(0, k.lastIndexOf('/'))) around.push(k.slice(0, k.lastIndexOf('/')));
  return around.filter(k => k !== key);
}
const said = ref('');
watch(chosen, () => { said.value = chosen.value ? selection.value ?? '' : ''; });
/** Scrolls the columns so that the fields of the selection are side by side. Only this action does that. */
async function together() {
  const start = row.value?.key ?? related.value?.[0]?.target;
  if (!start) return;
  const byColumn = Map.groupBy([...new Set([start, ...relatedKeys.value])].filter(k => columnOf(k)), k => columnOf(k)!.column), first = columnOf(start)!.column;
  for (const [i, keys] of byColumn) await layers.get(shown.value[i].id)?.open(keys.flatMap(k => aroundOf(k, shown.value[i])));
  const values = new Set(relatedLines.value?.filter(l => l.role === 'value').flatMap(l => [l.from, l.to]));
  const at = point(start), anchor = layers.get(shown.value[first].id)!;
  const y = at && !at.edge ? at.y : anchor.bring([start], area.value.height / 2);
  for (const [i, keys] of byColumn) if (i !== first) layers.get(shown.value[i].id)?.bring(keys, y, keys.filter(k => values.has(k)));
  const used = [...byColumn.keys()], left = edges.value[Math.min(...used)].left, right = edges.value[Math.max(...used)].right, el = box.value!;
  if (left < el.scrollLeft) el.scrollLeft = left;
  else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.min(left, right - el.clientWidth);
  said.value = `Related fields shown in ${byColumn.size} ${byColumn.size === 1 ? 'column' : 'columns'}`;
}
/** Shows a field wherever it is: in a hidden layer, a closed object or a part of the workspace that is scrolled away. */
async function goTo(key: string, choose = true) {
  const part = parts.value.find(p => within(key, p)), layer = every.value.find(c => part && c.parts[part]);
  if (!part || !layer) return;
  view.hidden = view.hidden.filter(id => id !== layer.id);
  await nextTick();
  const at = whereIs(key);
  if (!at) return;
  if (choose) view.selected = at;
  box.value!.querySelector(`[data-column="${CSS.escape(at.column)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  await layers.get(at.column)?.reveal(key, aroundOf(key, shown.value.find(c => c.id === at.column)!));
}
async function goToField(key: string) {
  large.value = false;
  open.value = undefined;
  await goTo(key);
}
watch(session.wanted, async w => {
  if (w?.doc !== doc.id) return;
  session.wanted.value = undefined;
  const at = w.field ? { key: w.field, relation: undefined } : locate(w.finding, relations.value, parts.value);
  if (!at?.key || !await leave()) return;
  open.value = undefined;
  await goTo(at.key);
  const r = document.activeElement?.getBoundingClientRect();
  if (at.relation && r) showRelation(at.relation, r.left, r.right, r.top);
}, { immediate: true });

async function toggle(key: string) {
  const opening = !view.opened.includes(key), layer = shown.value.find(c => c.view === key)?.layer;
  view.opened = opening ? [...view.opened, key] : view.opened.filter(k => k !== key);
  await nextTick();
  const column = [...box.value!.querySelectorAll<HTMLElement>('[data-column]')].find(e => e.dataset.column === (opening ? `view:${key}` : layer));
  if (opening) column?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  // Focus would be lost with a closed column, so it goes to the layer that the column came from.
  else if (document.activeElement === document.body) (column ?? box.value!).querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
}
const toggleLayer = (id: string) => { view.hidden = view.hidden.includes(id) ? view.hidden.filter(x => x !== id) : [...view.hidden, id]; };
const modes: { mode: Mode; label: string; title: string }[] = [
  { mode: 'all', label: 'All', title: 'Show all connections' },
  { mode: 'focus', label: 'Focus', title: 'Show only the connections of what is selected' },
  { mode: 'hide', label: 'Hide', title: 'Show no connections' },
];
</script>
<template>
  <div ref="root" class="workspace" @keydown.esc="cancel" @input="written" @change="written" @click="written">
    <div class="bar" :inert="large">
      <h1 class="cut">{{ session.titleOf(doc) }}</h1>
      <span class="muted kind">{{ heading.kind }} {{ heading.version }}</span>
      <span v-if="!selection && !mappable && !several && !inSchema" class="muted cut about" :title="heading.about">{{ heading.about }}</span>
      <span v-else class="about">
        <button v-if="selection" class="selection cut" :disabled="Boolean(asking)" :title="`Show the mapping. ${selection}`" @click="showSelected($event.currentTarget as HTMLElement)">{{ selection }}</button>
        <button v-if="mappable" class="bordered" :title="`Connect ${shortName(mappable.key)} with a field that you choose next`" @click="pick">Map to another field</button>
        <button v-if="writable" class="bordered" :title="`Write how ${shortName(writable.key)} is filled, or that it is left out`" @click="startRule()">Write a rule</button>
        <button v-if="several" class="bordered" title="Copy several fields into it, or fill it with another mapping" @click="startRule(several, true)">Fill several fields</button>
        <button v-if="selection" class="bordered" title="Scroll the columns so that the connected fields are visible together" @click="together">Reveal related fields</button>
        <button v-if="inSchema" class="bordered schema" aria-label="Show in schema" title="Show in schema" @click="session.openDefinition(inSchema.path, inSchema.id, inSchema.field)"><Icon name="schema" /><span>Show in schema</span></button>
      </span>
      <button v-if="doc.kind === 'mapping'" class="bordered" :disabled="Boolean(asking)" title="Show and change its name, inputs, schema versions and file" @click="showSelf($event.currentTarget as HTMLElement)">About this mapping</button>
      <button v-if="named" class="bordered" :disabled="Boolean(asking)" title="Show and change the named values that rules can read" @click="showValues($event.currentTarget as HTMLElement)">Named values</button>
      <span class="hidden" role="status">{{ said }}</span>
      <slot name="view" />
      <details v-if="uses.length" @keydown.esc="($event.currentTarget as HTMLDetailsElement).open = false">
        <summary title="Show the message parts that this mapping fills"><Icon name="chevron" />Used in {{ uses.length }} {{ uses.length === 1 ? 'place' : 'places' }}</summary>
        <ul class="layers"><li v-for="u in uses" :key="`${u.path}#${u.ref.call}/${u.ref.part}`"><button class="use" @click="session.showPart(u.path, u.ref)"><span>{{ u.part }}</span> <span class="muted">{{ u.where }}, in {{ u.integration }}</span></button></li></ul>
      </details>
      <fieldset class="modes">
        <legend class="hidden">Connections</legend>
        <span aria-hidden="true" class="muted word">Connections</span>
        <label v-for="m in modes" :key="m.mode" :title="m.title" :class="{ on: layout.connections === m.mode }"><input v-model="layout.connections" class="hidden" type="radio" :name="`connections-${doc.id}`" :value="m.mode" />{{ m.label }}</label>
      </fieldset>
      <details @keydown.esc="($event.currentTarget as HTMLDetailsElement).open = false">
        <summary><Icon name="chevron" />Layers<template v-if="view.hidden.length"> ({{ view.hidden.length }} hidden)</template></summary>
        <fieldset class="layers">
          <legend class="hidden">Visible layers</legend>
          <label v-for="l in workspace.layers" :key="l.id"><input type="checkbox" :checked="!view.hidden.includes(l.id)" @change="toggleLayer(l.id)" /> {{ l.title }} <span class="muted">{{ l.contexts[0]?.title }}</span></label>
        </fieldset>
      </details>
    </div>
    <div ref="box" class="columns" :inert="large">
      <ConnectionLines v-if="lines.length" :style="{ top: `${area.top}px` }" :lines :width="(edges.at(-1)?.right ?? 0) + 48" :height="area.height" :related="relatedIds" :chosen @choose="choose" />
      <template v-for="c in shown" :key="c.id">
        <div class="column" :data-column="c.id" :style="{ width: `${widthOf(c)}px` }">
          <LayerColumn
            :ref="el => keep(c.id, el)" v-model:expanded="view.expanded[c.id]" :column="c" :opened="view.opened" :state :cell :mapping="mappingOf(c)" :drag :width="fieldsWidth(c)" :selected="row?.column === c.id ? row.key : undefined"
            @select="select(c, $event)" @toggle="toggle" @card="(n, el) => showOf(c, n, el)" @cell="(n, x, el) => showCell(c, n, x, el)" @mapping="view.mapping[c.id] = { ...view.mapping[c.id], shown: $event }" @divide="divide(c, $event)"
          />
        </div>
        <div class="gutter" :style="{ width: `${gapAfter(c)}px` }">
          <SplitHandle :model-value="widthOf(c)" :label="`Width of ${c.title}${c.subtitle ? `, ${c.subtitle}` : ''}`" :min="cellWidth(c) ? MIN + MAPPING.min : MIN" :max="cellWidth(c) ? 1800 : 900" @update:model-value="resize(c, $event)" />
          <SplitHandle v-if="c !== shown.at(-1)" class="gap" :model-value="gapAfter(c)" :label="`Space for connections after ${c.title}${c.subtitle ? `, ${c.subtitle}` : ''}`" :min="MIN_GAP" :max="800" @update:model-value="view.gaps[c.id] = $event" />
        </div>
      </template>
      <button v-for="n in nodes" :key="n.target" class="node" :style="{ left: `${n.x}px`, top: `${area.top + n.y - 12}px` }" :aria-label="`Show the ${n.sign === 'if' ? 'if and else branches' : 'mapping'}. ${n.text}`" :title="n.text" @click="showList(n.list, $event.currentTarget as HTMLElement)"><Icon v-if="n.icon" :name="n.icon" /><span v-else aria-hidden="true">{{ n.sign }}</span></button>
    </div>
    <div class="hint" :class="{ empty: !hint }">
      <p role="status">{{ hint }}</p>
      <button v-if="hint" class="icon" :aria-label="picked || asking ? 'Cancel' : 'Close this message'" :title="picked || asking ? 'Cancel (Esc)' : 'Close'" @click="cancel"><Icon name="close" /></button>
    </div>
    <OperationCard v-if="open" v-show="!asking" ref="card" v-model:large="large" :doc :relations="cardRelations" :chosen :names :findings="marks.byRelation" :field-name="fieldName" :title-of="titleOf" :text-of="textOf" :note="open.note" :branches="conditionOf(cardRelations)" :removal :rule :write :condition :write-condition="writeTest" :around :values :self :outer-of="outerOf" :inner="Boolean(open.inner)" @outer="showOuter" @back="showInner" :unchangeable="editable && ('refused' in editable ? editable.refused : '')" :left="Boolean(left)" :accepted :accept="acceptWarning" :subject="open.subject" :at="open.at" @remove="removeChosen" @change="changeRule" @condition="startCondition" @value="startValue" @unvalue="dropValue" @other="otherCases" @uncondition="uncondition" @fill="fill" @cancel="cancelRule" @pick="ask" @unaccept="unaccept" @close="closeCard" @choose="chooseInCard" @field="goToField" @together="together" />
  </div>
</template>
<style scoped>
.workspace { container-type: inline-size; position: relative; display: flex; flex-direction: column; height: 100%; }
.bar { display: flex; align-items: center; gap: 10px; padding: 0 var(--edge); height: var(--bar-height); flex: none; border-bottom: 1px solid var(--line); }
.bar > * { white-space: nowrap; }
.about { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; }
.muted.about { display: block; }
.selection { color: var(--accent); min-width: 48px; }
.about .bordered { flex: none; }
.schema { display: flex; align-items: center; gap: 4px; }
/* Words that are also somewhere else go first. Then the selection gets a row of its own, always, so that nothing moves when it changes. */
@container (max-width: 1500px) { .kind, .word { display: none; } }
/* In one row there is only room for the icon. */
@container (min-width: 1290.1px) { .schema span { display: none; } }
@container (max-width: 1290px) {
  .bar { flex-wrap: wrap; height: auto; row-gap: 0; }
  .bar > * { min-height: var(--control-height); }
  .bar > h1 { flex: 1 1 120px; line-height: var(--bar-height); }
  .about, .muted.about { order: 1; flex: 0 0 100%; flex-wrap: wrap; min-height: var(--bar-height); }
  .muted.about { line-height: var(--bar-height); }
}
.node { position: absolute; z-index: 2; width: 24px; height: 24px; padding: 0; border: 1px solid var(--accent); border-radius: 50%; background: var(--raised); color: var(--accent); font-weight: var(--strong); line-height: 1; }
.node:hover:not(:disabled) { background: var(--selected); }
.node svg { display: block; margin: auto; }
details { position: relative; }
summary { display: flex; align-items: center; gap: 2px; height: var(--control-height); padding: 0 8px 0 4px; border-radius: var(--radius); cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary svg { width: 14px; height: 14px; color: var(--muted); }
[open] > summary svg { transform: rotate(90deg); }
summary:hover { background: var(--hover); }
fieldset { margin: 0; padding: 0; border: 0; }
.layers { position: absolute; right: 0; top: 100%; z-index: 5; display: grid; gap: 2px; margin: 4px 0 0; padding: 8px 12px; background: var(--raised); border: 1px solid var(--control); border-radius: var(--radius-large); box-shadow: var(--shadow); }
label { display: flex; align-items: center; gap: 6px; min-height: 26px; }
ul.layers { width: max-content; max-width: min(640px, 80vw); max-height: 60vh; overflow: auto; list-style: none; }
.use { min-height: 26px; text-align: left; white-space: normal; }
.use span:first-child { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
/* Over the lower edge, so that nothing moves while a field is dragged. */
.hint { position: absolute; left: 50%; bottom: 12px; z-index: 3; transform: translateX(-50%); pointer-events: none; display: flex; align-items: center; gap: 8px; max-width: calc(100% - 24px); padding: 4px 6px 4px 12px; background: var(--raised); border: 1px solid var(--control); border-radius: var(--radius-large); box-shadow: var(--shadow); }
/* Still in the page, so that a new text is read out. */
.hint.empty { clip-path: inset(50%); }
.hint p { min-height: 1.4em; }
.hint button { pointer-events: auto; }
.columns { position: relative; display: flex; flex: 1; min-height: 0; overflow: auto hidden; background: var(--canvas); }
/* Solid and above the lines, so that nothing is drawn over a field or takes a click from it. */
.column { background: var(--bg); position: relative; z-index: 1; flex: none; height: 100%; }
.gutter { position: relative; z-index: 1; flex: none; display: flex; pointer-events: none; }
.gap { margin-left: auto; border-left: 0; border-right: 1px solid var(--line); }
.gutter > * { pointer-events: auto; }
</style>
