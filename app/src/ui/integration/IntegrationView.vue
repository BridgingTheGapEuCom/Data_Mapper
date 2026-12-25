<script setup lang="ts">
// An integration at two levels of detail: the overview with its systems and calls, which can be edited here, and the
// workspace with the messages and fields of every call.
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { Change, FileEdit } from '../../domain/change';
import { assignmentKey, callKey, findingsOf, worst } from '../../domain/integration';
import { describe as describeCall, IntegrationEditor } from '../../domain/integrationEdit';
import { Schemas } from '../../domain/project';
import type { TreeNode } from '../../domain/tree';
import { useSession, type Doc } from '../session';
import SplitHandle from '../SplitHandle.vue';
import TreePanel from '../tree/TreePanel.vue';
import WorkspaceView from '../workspace/WorkspaceView.vue';
import IntegrationProperties from './IntegrationProperties.vue';
import LevelSwitch from './LevelSwitch.vue';
import NewCall from './NewCall.vue';
import NewEntity from './NewEntity.vue';
import NewMapping, { type MappingForm } from '../properties/NewMapping.vue';
import { callerOptions, fileOptions, inputName, interfaceOptions, originOptions } from './options';
import OverviewFlow from './OverviewFlow.vue';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), view = session.view(doc.id), { properties, systems } = session.layout;
const unit = computed(() => session.unitOf(doc)), file = computed(() => unit.value?.integration?.doc);
const editor = computed(() => file.value && new IntegrationEditor(session.project.value!, doc.path)), model = computed(() => editor.value?.model);
const findings = computed(() => session.resultOf(doc)?.findings ?? []), names = computed(() => session.namesOf(doc));
const schemas = computed(() => new Schemas(session.project.value!, file.value!.schemas, unit.value!.folder));

// ---- the two levels ----
const root = useTemplateRef('root'), level = computed({ get: () => view.level ?? 'overview', set: change });
const visited = ref(view.level === 'details');
async function change(to: 'overview' | 'details', focus = true) {
  // The call that is selected in one level is shown in the other one.
  if (to === 'overview' && view.selected) {
    const { selected } = view, relation = 'relation' in selected ? session.relationsOfDoc(doc).find(r => r.id === selected.relation) : undefined;
    const [call, part] = (relation?.part ?? ('key' in selected ? selected.key : '')).split('/'), column = 'column' in selected ? selected.column.replace(/^view:/, '').split(/[/:]/)[0] : call;
    const key = [part ? assignmentKey({ call, part }) : '', callKey(column)].find(k => model.value?.entity(k));
    if (key) view.entity = key;
  }
  view.level = to === 'details' ? to : undefined;
  if (to === 'details') visited.value = true;
  await nextTick();
  if (focus) root.value?.querySelector<HTMLElement>(`.level-${to} .bar .modes input:checked`)?.focus();
  const e = model.value?.entity(view.entity);
  if (to === 'overview' && view.entity) flow.value?.show(view.entity);
  if (to === 'details' && e?.kind === 'assignment') { session.showPart(doc.path, { call: e.use.id, part: e.part.id }); return; }
  if (to === 'details' && e?.kind === 'call') {
    view.hidden = view.hidden.filter(h => h !== e.use.id);
    await nextTick();
    root.value?.querySelector(`[data-column="${CSS.escape(e.use.id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

// ---- the selection ----
const flow = useTemplateRef('flow'), tree = useTemplateRef('tree'), panel = useTemplateRef('panel');
/** What is selected, as long as the file still has it. */
const selected = computed(() => model.value?.entity(view.entity) ? view.entity : undefined);
const inventory = computed(() => model.value?.inventory() ?? []), unused = computed(() => {
  const m = model.value!;
  return m.doc.systems.reduce((n, x) => n + (x.interfaces?.length ? x.interfaces.filter(i => !m.callsTo(i).length).length : m.starts(x) ? 0 : 1), 0);
});
view.expanded.systems ??= inventory.value.map(s => s.key);
const around = (key: string) => key.split('/').slice(1).map((_, i) => key.split('/').slice(0, i + 1).join('/'));
const adding = shallowRef<{ /** The key of the message part that gets a mapping. */ mapping?: string; system?: string; call?: { caller?: string; face?: string } }>();
function select(key: string) {
  adding.value = undefined;
  view.entity = key;
}
/** Selects something that can be out of sight. */
async function show(key: string, focus = false) {
  select(key);
  await nextTick();
  if (model.value?.entity(key)?.kind !== 'assignment') await tree.value?.open(around(key));
  if (model.value?.entity(key)?.kind !== 'assignment') tree.value?.bring([key], 120);
  flow.value?.show(key);
  if (focus) focusPanel();
}
const sections = computed(() => { const e = model.value?.entity(selected.value); return e?.kind === 'call' || e?.kind === 'assignment' ? session.workspaceOf(doc)?.layers.find(l => l.id === e.use.id)?.contexts[0]?.sections ?? [] : []; });
watch(session.wanted, async w => {
  if (w?.doc !== doc.id) return;
  const { interface: face, part, call, mapping } = w.finding.at, key = face && (part && model.value?.keyOf(part) || model.value?.keyOf(face));
  // What fills a part is chosen in the overview and shown in the workspace, so it is shown in the level that is open.
  const own = call !== undefined && mapping === undefined && level.value === 'overview' ? [part === undefined ? '' : assignmentKey({ call, part }), callKey(call)].find(k => model.value?.entity(k)) : undefined;
  if (own) { session.wanted.value = undefined; properties.open = true; await show(own, true); return; }
  // Everything else about a mapping is shown in the workspace, which also waits for it.
  if (!key) { if (level.value !== 'details') await change('details', false); return; }
  session.wanted.value = undefined;
  if (level.value !== 'overview') await change('overview', false);
  properties.open = true;
  // It may be something that no call uses, and that is only there.
  systems.open = true;
  await show(key, true);
}, { immediate: true });

// ---- the panels ----
const propertiesButton = useTemplateRef('propertiesButton');
function closeProperties() { adding.value = undefined; properties.open = false; propertiesButton.value?.focus(); }
function describe() { view.entity = undefined; adding.value = undefined; properties.open = true; propertiesButton.value?.focus(); }
async function focusPanel() { await nextTick(); if (properties.open) panel.value?.focus(); else propertiesButton.value?.focus(); }

// ---- changes ----
async function make(c: Change): Promise<string | undefined> {
  if ('refused' in c) return c.refused;
  await session.applyFile(doc, c.edit);
  return undefined;
}
async function apply(edit: FileEdit) {
  if (await session.applyFile(doc, edit) && edit.select) await show(edit.select, true);
}
/** The system that gets a new interface: the one that is selected, or that contains what is selected. */
const owner = computed(() => { const e = model.value?.entity(selected.value); return !e ? undefined : e.kind === 'call' || e.kind === 'assignment' ? e.use.system : e.system; });
function start(system?: string) { adding.value = { system }; properties.open = true; }
async function add(name: string, protocol: string): Promise<string | undefined> {
  const id = adding.value!.system, system = id === undefined ? undefined : model.value!.entity(id);
  const c = system?.kind === 'system' ? editor.value!.addInterface(system, name, protocol) : editor.value!.addSystem(name);
  if ('refused' in c) return c.refused;
  // Nothing uses it yet, so this is the only place where it can be seen.
  systems.open = true;
  await apply(c.edit);
  return undefined;
}
function startCall(call: { caller?: string; face?: string }) { adding.value = { call }; properties.open = true; }
async function addCall(caller: string, face: string): Promise<string | undefined> {
  const from = model.value!.entity(caller || undefined), c = editor.value!.addCall(from?.kind === 'call' ? from : undefined, face);
  if ('refused' in c) return c.refused;
  await apply(c.edit);
  return undefined;
}
// ---- a mapping for a message part ----
function startMapping() { const e = model.value?.entity(selected.value); if (e?.kind === 'assignment') { adding.value = { mapping: e.key }; properties.open = true; } }
const definition = (id?: string) => id === undefined ? 'no schema yet' : schemas.value.definition(id)?.name ?? id;
/** Only a part with a schema can be read, because an input needs a definition. */
/** The part as the file has it now. Undo can take it away while the form is open. */
const receiver = computed(() => { const e = model.value?.entity(adding.value?.mapping); return e?.kind === 'assignment' ? e : undefined; });
watch(receiver, e => { if (!e && adding.value?.mapping) adding.value = undefined; });
const sources = computed(() => receiver.value ? model.value!.origins(receiver.value).filter(o => editor.value!.typeOf(o.part)) : []);
const suggest = (key: string) => inputName(definition(sources.value.find(o => o.key === key)?.part.schema?.definition));
async function addMapping(form: MappingForm): Promise<string | undefined> {
  const c = editor.value!.addMapping(receiver.value!, { name: form.name, file: form.file, inputs: form.inputs.map(i => ({ name: i.name, from: sources.value.find(o => o.key === i.value)?.ref })) });
  if ('refused' in c) return c.refused;
  await apply(c.edit);
  return undefined;
}
function showSchema(path: string, definition?: string) { if (definition) session.openDefinition(path, definition); else session.openDoc('schema', path); }
function showSchemas() { Object.assign(session.layout.sidebar, { open: true, list: 'schema' }); }
function cancel() { adding.value = undefined; focusPanel(); }
async function remove() {
  const key = selected.value!, e = model.value!.entity(key)!, r = e.kind === 'call' ? editor.value!.removeCall(e) : e.kind === 'assignment' ? undefined : editor.value!.removal(e);
  if (!r || !('edit' in r) || !await session.applyFile(doc, r.edit)) return;
  // What was around it is next.
  const next = e.kind === 'call' ? e.use.caller && callKey(e.use.caller.id) : key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : undefined;
  if (next && model.value?.entity(next)) await show(next, true);
  else { view.entity = undefined; focusPanel(); }
}
// When undo takes away what had the focus, the panel gets it.
watch(model, async () => {
  if (session.active.value?.id !== doc.id || level.value !== 'overview') return;
  await nextTick();
  if (document.activeElement === document.body && !session.question.value && !adding.value) focusPanel();
}, { flush: 'post' });

const mark = (n: TreeNode) => { const e = model.value?.entity(n.key); return e && worst(findingsOf(e, findings.value)); };
const info = (n: TreeNode) => { const l = mark(n); return { notes: l ? [`has ${l === 'error' ? 'an error' : 'a warning'}`] : [] }; };
</script>
<template>
  <div ref="root" class="integration">
    <div class="level-overview" :class="{ away: level !== 'overview' }" :inert="level !== 'overview'">
      <div class="bar">
        <h1 class="cut">{{ session.titleOf(doc) }}</h1><span class="muted">Integration {{ file?.version }}</span>
        <button v-if="selected" class="bordered" title="Show the version, the file and other facts about the integration" @click="describe">About this integration</button>
        <LevelSwitch v-model="level" class="switch" />
        <button class="bordered" :aria-expanded="systems.open" title="Show or hide all systems and interfaces, also those that no call uses" @click="systems.open = !systems.open">Systems<template v-if="model && unused"> ({{ unused }} not used)</template></button>
        <button ref="propertiesButton" class="bordered" :aria-expanded="properties.open" title="Show or hide the properties" @click="properties.open = !properties.open">Properties</button>
      </div>
      <div v-if="editor && model && file" class="area">
        <template v-if="systems.open">
          <div class="side" :style="{ width: `${systems.width}px` }">
            <TreePanel ref="tree" v-model:expanded="view.expanded.systems" :roots="inventory" label="Systems" noun="systems" :selected :info @select="select($event.key)">
              <template #action="{ node }"><span v-if="mark(node)" class="level" :class="mark(node)" aria-hidden="true">{{ mark(node) === 'error' ? '✕' : '!' }}</span></template>
            </TreePanel>
            <div class="add">
              <button class="bordered" title="Add an application or platform that takes part" @click="start()">Add system</button>
              <button class="bordered" :disabled="!owner" :title="owner ? `Add an interface that ${owner.name} offers` : 'Select a system first'" @click="start(owner!.id)">Add interface</button>
            </div>
          </div>
          <SplitHandle v-model="systems.width" label="Width of the systems" :min="200" :max="600" />
        </template>
        <OverviewFlow ref="flow" :doc="file" :model :findings :selected @select="select" />
        <template v-if="properties.open">
          <SplitHandle v-model="properties.width" after label="Width of the properties" :min="260" :max="700" />
          <div class="side" :style="{ width: `${properties.width}px` }">
            <NewCall v-if="adding?.call" :key="JSON.stringify(adding.call)" v-bind="adding.call" :callers="callerOptions(editor)" :interfaces="interfaceOptions(editor)" :add="addCall" @cancel="cancel" />
            <NewMapping v-else-if="receiver" :folder="unit!.folder" :files="fileOptions(editor.mappingChoices())" :sources="originOptions(editor, sources, definition)" :fills="`${model.title(receiver)} of ${describeCall(receiver.use)}`" :suggest :add="addMapping" @cancel="cancel" />
            <NewEntity v-else-if="adding && !adding.mapping" :key="adding.system ?? ''" :system="adding.system === undefined ? undefined : owner?.name" :add @cancel="cancel" />
            <IntegrationProperties v-else ref="panel" :key="selected" :editor :selected :findings :names :path="doc.path" :schemas :sections :change="make" @show="show($event, true)" @add="'edit' in $event && apply($event.edit)" @interface="start(owner!.id)" @call="startCall" @schema="showSchema" @schemas="showSchemas" @new-mapping="startMapping" @mapping="(path, id) => session.openDoc('mapping', path, id)" @remove="remove" @details="change('details')" @close="closeProperties" />
          </div>
        </template>
      </div>
    </div>
    <div v-if="visited" class="level-details" :class="{ away: level !== 'details' }" :inert="level !== 'details'">
      <WorkspaceView :doc><template #view><LevelSwitch v-model="level" /></template></WorkspaceView>
    </div>
  </div>
</template>
<style scoped>
.integration { position: relative; height: 100%; }
.integration > div { position: absolute; inset: 0; display: flex; flex-direction: column; }
.integration > .away { visibility: hidden; }
.bar { display: flex; align-items: center; gap: 10px; padding: 0 var(--edge); min-height: var(--bar-height); flex: none; flex-wrap: wrap; border-bottom: 1px solid var(--line); white-space: nowrap; }
.switch { margin-left: auto; }
.area { display: flex; flex: 1; min-height: 0; }
.side { flex: 0 1 auto; min-width: 0; display: flex; flex-direction: column; }
.add { display: flex; gap: 6px; flex: none; padding: 6px; border-top: 1px solid var(--line); }
.side :deep(.action) { min-width: 20px; justify-content: flex-end; }
</style>
