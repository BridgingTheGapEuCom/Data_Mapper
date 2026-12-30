<script setup lang="ts">
// One UDM document in two views: the structure with its references followed, and each definition once.
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { originalsOf } from '../domain/project';
import { copiesOf } from '../domain/schema';
import { schemaUsers } from '../domain/schemaUse';
import { SchemaEditor, type Change, type NewDefinition, type NewField } from '../domain/schemaEdit';
import { isPart, type TreeNode } from '../domain/tree';
import NewItem from './schema/NewItem.vue';
import { useOnlyOriginal, useOriginal } from './convert/original';
import PropertiesPanel from './schema/PropertiesPanel.vue';
import { provideLocked, useSession, type Doc } from './session';
import SplitHandle from './SplitHandle.vue';
import TreePanel from './tree/TreePanel.vue';

const { doc } = defineProps<{ doc: Doc }>();
type Tab = 'structure' | 'definitions';
const session = useSession(), view = session.view(doc.id), { properties } = session.layout;
const locked = provideLocked(session, doc);
const model = computed(() => session.schemaOf(doc)), findings = computed(() => session.resultOf(doc)?.findings ?? []), names = computed(() => session.namesOf(doc));
const originals = computed(() => session.project.value!.schemas.filter(s => s.path === doc.path).flatMap(originalsOf).map(path => ({ path, there: session.project.value!.files.has(path) })));
const copies = computed(() => copiesOf(session.project.value!, doc.path));
const structure = computed(() => model.value?.structure() ?? []), definitions = computed(() => model.value?.definitionList() ?? []);
view.expanded.schema ??= structure.value.length === 1 ? [structure.value[0].key] : [];
view.expanded.definitions ??= ['named'];

/** What is being added. It is here because a finding can be revealed as soon as the view is made. */
interface Adding { into?: string; after?: string; field?: { into: string; role: string; note?: string } }
const adding = shallowRef<Adding>();

const trees = { structure: useTemplateRef('structureTree'), definitions: useTemplateRef('definitionsTree') };
const tabs: { tab: Tab; label: string; title: string }[] = [
  { tab: 'structure', label: 'Structure', title: 'Show the whole structure, with references followed' },
  { tab: 'definitions', label: 'Definitions', title: 'Show each definition once' },
];
const tab = computed<Tab>(() => view.tab ?? 'structure');
/** The selected row, as long as the schema still has it. */
const selected = computed(() => view.selected && 'key' in view.selected && model.value?.item(view.selected.key) ? view.selected.key : undefined);
/** It is only looked at while the panel is there. */
const original = useOriginal(session, () => properties.open && session.active.value?.id === doc.id ? doc.path : undefined), said = useOnlyOriginal(session, doc.path, original);
const idOf = (key: string) => key.slice(key.lastIndexOf('/') + 1);

/** The rows around a key that have to be open. */
function around(to: Tab, key: string) {
  const steps = key.split('/'), inside = steps.slice(1).map((_, i) => steps.slice(0, i + 1).join('/'));
  return to === 'structure' ? inside : [model.value!.item(steps[0])?.definition.name ? 'named' : 'anonymous', ...inside];
}
const keyIn = (to: Tab, id: string) => to === 'structure' ? model.value?.find(id) : model.value?.own(id);
let place: string | undefined; // the last place in the structure, to come back to the same one of several
function select(node: TreeNode) {
  if (node.kind === 'group') return;
  adding.value = undefined;
  view.selected = { column: tab.value, key: node.key };
}
/** The other view shows what is selected in this one. */
async function switchTo(to: Tab) {
  const id = selected.value && idOf(selected.value);
  if (tab.value === 'structure') place = selected.value;
  view.tab = to === 'definitions' ? to : undefined;
  const key = id && (to === 'structure' && place && idOf(place) === id ? place : keyIn(to, id));
  if (!key) return;
  view.selected = { column: to, key };
  await nextTick();
  await trees[to].value?.open(around(to, key));
  trees[to].value?.bring([key], 120);
}
async function go(to: Tab, id: string) {
  const key = keyIn(to, id);
  if (key) await reveal(to, key);
}
async function reveal(to: Tab, key: string) {
  adding.value = undefined;
  if (tab.value === 'structure') place = selected.value;
  view.tab = to === 'definitions' ? to : undefined;
  view.selected = { column: to, key };
  await nextTick();
  await trees[to].value?.reveal(key, around(to, key));
}
const toggleButton = useTemplateRef('toggleButton');
function closeProperties() { adding.value = undefined; properties.open = false; toggleButton.value?.focus(); }
/** Without a selection, the panel describes the schema itself. The button goes away, so the focus moves on. */
function describeSchema() { view.selected = undefined; properties.open = true; toggleButton.value?.focus(); }
watch(session.wanted, w => {
  if (w?.doc !== doc.id) return;
  session.wanted.value = undefined;
  const id = w.finding.at.id;
  // The way that was taken in a mapping, when the structure starts there too.
  if (w.field && structure.value.some(n => n.key === w.field!.split('/')[0]) && model.value?.item(w.field)) return void reveal('structure', w.field);
  // A definition has a row of its own only there.
  if (id) go(model.value?.item(id) ? 'definitions' : tab.value, id);
}, { immediate: true });

// ---- changes ----
const editor = computed(() => model.value && new SchemaEditor(session.project.value!, doc.path));
async function change(c: Change): Promise<string | undefined> {
  if ('refused' in c) return c.refused;
  await session.applyFile(doc, c.edit);
  return undefined;
}
/** The mappings and message parts that use what is selected. */
const users = computed(() => properties.open && selected.value ? schemaUsers(session.project.value!, doc.path, idOf(selected.value)) : []);
const room = computed(() => selected.value && !locked.value ? editor.value?.room(model.value?.item(selected.value)) : undefined);
function startField() {
  const { into, after, role } = room.value!, places = into.name ? model.value!.placesOf(into.id).length : 0;
  adding.value = { into: into.id, after, field: { into: model.value!.nameOf(into), role, note: places > 1 ? `${into.name} is used in ${places} places. The field is added to all of them.` : undefined } };
  properties.open = true;
}
function startDefinition() { adding.value = {}; properties.open = true; }
function cancelAdding() {
  adding.value = undefined;
  trees[tab.value].value?.box()?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
}
async function add(item: NewField | NewDefinition): Promise<string | undefined> {
  const { into, after } = adding.value!, from = selected.value, here = tab.value;
  const c = into ? editor.value!.addField(into, after, item as NewField) : editor.value!.addDefinition(item);
  if ('refused' in c) return c.refused;
  if (!await session.applyFile(doc, c.edit)) return undefined;
  adding.value = undefined;
  const id = c.edit.select!;
  if (!into) { await go('definitions', id); return undefined; }
  // In the structure, the field is shown where the user is, and not at another place of the same definition.
  const up = (key: string) => key.slice(0, key.lastIndexOf('/')), row = from && model.value?.item(from), beside = row && row.element && !row.types.some(d => d.id === into);
  const key = here === 'structure' && from ? `${!beside ? from : isPart(row.element!) ? up(up(from)) : up(from)}/${id}` : keyIn(here, id)!;
  await reveal(here, model.value?.item(key) ? key : keyIn(here, id)!);
  return undefined;
}
/** A new kind has a simple type at first. It is selected, so the right type can be chosen at once. */
async function addKind(definition: string) {
  const from = selected.value!, c = editor.value!.addKind(definition);
  if ('refused' in c || !await session.applyFile(doc, c.edit)) return;
  const id = c.edit.select!, key = `${from}/${id}`;
  await reveal(tab.value, tab.value === 'structure' && model.value?.item(key) ? key : keyIn(tab.value, id)!);
}
async function removeSelected() {
  const key = selected.value!, item = model.value!.item(key)!, r = editor.value!.removal(item);
  if (!('edit' in r) || !await session.applyFile(doc, r.edit)) return;
  // What was around it is next.
  const next = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : undefined;
  if (next && model.value?.item(next)) await reveal(tab.value, next);
  else { view.selected = undefined; await nextTick(); cancelAdding(); }
}
// When undo takes away the row or the input that had the focus, the tree gets it.
watch(model, async () => {
  if (session.active.value?.id !== doc.id) return;
  await nextTick();
  if (document.activeElement === document.body && !session.question.value && !adding.value) cancelAdding();
}, { flush: 'post' });

type Level = 'error' | 'warning';
const levels = computed(() => {
  const all = new Map<string, Level>();
  for (const f of findings.value) if (f.at.id && (f.severity === 'error' || f.severity === 'warning') && all.get(f.at.id) !== 'error') all.set(f.at.id, f.severity);
  return all;
});
/** In the structure, a field also shows the problems of the definitions behind it, which have no row there. */
function level(node: TreeNode): Level | undefined {
  if (!levels.value.size || node.kind === 'group') return undefined;
  const item = model.value?.item(node.key), ids = [idOf(node.key), ...tab.value === 'structure' ? item?.types.map(d => d.id) ?? [] : []];
  const found = ids.flatMap(id => levels.value.get(id) ?? []);
  return found.includes('error') ? 'error' : found[0];
}
const info = (node: TreeNode) => { const l = level(node); return { notes: l ? [`has ${l === 'error' ? 'an error' : 'a warning'}`] : [] }; };
</script>
<template>
  <div class="schema">
    <div class="bar">
      <h1 class="cut">{{ session.titleOf(doc) }}</h1><span class="muted">Schema {{ model?.doc.version }}</span>
      <button v-if="selected" class="bordered" title="Show the version, the file and other facts about the schema" @click="describeSchema">About this schema</button>
      <fieldset class="modes">
        <legend class="hidden">View</legend>
        <span aria-hidden="true" class="muted">View</span>
        <label v-for="t in tabs" :key="t.tab" :title="t.title" :class="{ on: tab === t.tab }"><input class="hidden" type="radio" :name="`view-${doc.id}`" :value="t.tab" :checked="tab === t.tab" @change="switchTo(t.tab)" />{{ t.label }}</label>
      </fieldset>
      <button ref="toggleButton" class="bordered" :aria-expanded="properties.open" title="Show or hide the properties" @click="properties.open = !properties.open">Properties</button>
    </div>
    <div class="area">
      <div class="trees">
        <TreePanel v-show="tab === 'structure'" ref="structureTree" v-model:expanded="view.expanded.schema" :roots="structure" :label="session.titleOf(doc)" :selected :info @select="select">
          <template #tools>
            <button v-if="!locked" class="bordered" :disabled="!room" :title="room ? 'Add a field to the selected object, or after the selected field' : 'Select an object or a field first'" @click="startField">Add field</button>
            <button v-if="!locked" class="bordered add" title="Add a reusable definition" @click="startDefinition">Add definition</button>
          </template>
          <template #action="{ node }"><span v-if="level(node)" class="level" :class="level(node)" aria-hidden="true">{{ level(node) === 'error' ? '✕' : '!' }}</span></template>
        </TreePanel>
        <TreePanel v-show="tab === 'definitions'" ref="definitionsTree" v-model:expanded="view.expanded.definitions" :roots="definitions" :label="`Definitions of ${session.titleOf(doc)}`" noun="definitions and fields" :selected :info @select="select">
          <template #tools>
            <button v-if="!locked" class="bordered" :disabled="!room" :title="room ? 'Add a field to the selected object, or after the selected field' : 'Select an object or a field first'" @click="startField">Add field</button>
            <button v-if="!locked" class="bordered add" title="Add a reusable definition" @click="startDefinition">Add definition</button>
          </template>
          <template #action="{ node }"><span v-if="level(node)" class="level" :class="level(node)" aria-hidden="true">{{ level(node) === 'error' ? '✕' : '!' }}</span></template>
        </TreePanel>
      </div>
      <template v-if="properties.open && model">
        <SplitHandle v-model="properties.width" after label="Width of the properties" :min="260" :max="700" />
        <div class="side" :style="{ width: `${properties.width}px` }">
          <NewItem v-if="adding" :key="adding.into ?? ''" :doc="model.doc" :field="adding.field" :add @cancel="cancelAdding" />
          <PropertiesPanel v-else :key="selected" :model :editor="editor!" :change :selected :findings :names :path="doc.path" :copies :users :originals :origin="original" :said @kind="addKind" @connect="session.openDoc('connect', doc.path)" @again="session.openDoc('again', doc.path)" @original="session.showLine" @export="session.openDoc('export', doc.path)" @newer="session.openDoc('import', doc.path)" @compare="session.openDoc('compare', doc.path)" @user="session.showUser" @definition="go('definitions', $event)" @place="go(tab, $event)" @remove="removeSelected" @close="closeProperties" />
        </div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.schema { display: flex; flex-direction: column; height: 100%; }
.bar { display: flex; align-items: center; gap: 10px; padding: 0 var(--edge); min-height: var(--bar-height); flex: none; flex-wrap: wrap; border-bottom: 1px solid var(--line); white-space: nowrap; }
.modes { margin-left: auto; }
.area { display: flex; flex: 1; min-height: 0; }
.trees { flex: 1 1 0; min-width: 220px; display: flex; flex-direction: column; }
.add { margin-left: 4px; }
.trees :deep(.tools button) { flex: none; white-space: nowrap; }
.side { flex: 0 1 auto; min-width: 0; }
.trees :deep(.action) { min-width: 20px; justify-content: flex-end; }
</style>
