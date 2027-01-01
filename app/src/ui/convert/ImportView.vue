<script setup lang="ts">
// A schema from another format becomes a UDM file, or a new version of one that is there. The same tab also shows how a
// schema differs from its original. Nothing is added to the project before the architect has seen what it
// will be, and what is changed or lost on the way.
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { connectedSchema, importedSchema, nextVersion, pathName, usedIds, versionPath } from '../../domain/create';
import { placesIn, readCompanion, readingOf } from '../../domain/convert/companion';
import type { ImportAnswer } from '../../domain/convert/convert';
import { newerVersion, type NewerVersion } from '../../domain/convert/newerVersion';
import type { Ask, Choice, Choices } from '../../domain/convert/reread';
import { isBlocked, toConfirm, type Conversion, type Note } from '../../domain/convert/report';
import { checkFiles, type SourceFile } from '../../domain/convert/sources';
import { offers, withInterfaces } from '../../domain/integrationEdit';
import { compareVersions, withIds } from '../../domain/convert/versions';
import { allParts, fileName, linksOf, originalsOf } from '../../domain/project';
import { SchemaModel } from '../../domain/schema';
import { schemaUsers, usedIn, type SchemaUser } from '../../domain/schemaUse';
import type { TreeNode } from '../../domain/tree';
import { useSession, type Doc } from '../session';
import TreePanel from '../tree/TreePanel.vue';
import ConversionQuestions from './ConversionQuestions.vue';
import ConversionReport from './ConversionReport.vue';
import KeptChanges from './KeptChanges.vue';
import VersionChanges from './VersionChanges.vue';
import { bytesOf } from './original';
import { useWork } from './work';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), { platform } = session, first = useTemplateRef('first'), tree = useTemplateRef('tree');
const files = shallowRef<SourceFile[]>([]), main = ref(''), chosen = shallowRef<string[]>(), filter = ref(''), seen = ref(false), wrong = ref(''), refused = ref('');
/** The schema that gets a new version, or that is compared with its original. */
const base = computed(() => doc.path ? session.project.value?.schemas.find(s => s.path === doc.path) : undefined), looking = doc.kind === 'compare', connecting = doc.kind === 'connect', newer = Boolean(doc.path) && !looking && !connecting;
/** The files are the ones that the schema names, and nothing is chosen. */
const given = computed(() => looking || (connecting && Boolean(base.value && originalsOf(base.value).length)));
const kind = ref(''), picked = shallowRef<Record<string, number>>({}), same = shallowRef<Record<string, { id: string; at: string }>>({}), version = ref(base.value ? nextVersion(session.project.value!, base.value.doc) : '');
const name = ref(''), ownPath = ref<string>(), path = computed({ get: () => ownPath.value ?? (base.value ? versionPath(doc.path, base.value.doc.version, version.value) : `schemas/${pathName(name.value) || 'schema'}.udm.json`), set: v => { ownPath.value = v; } });
const work = useWork<ImportAnswer>(first), { answer, busy, problem } = work;
onMounted(() => { first.value?.focus(); if (given.value) void originals(); });
/** The originals as they are in the project. */
async function originals() {
  const s = base.value, all = s ? originalsOf(s) : [], read = await Promise.all(all.map(async path => ({ path, bytes: await bytesOf(session, path).catch(() => undefined) }))), without = read.find(f => !f.bytes);
  wrong.value = without ? `${without.path} is not there, or cannot be read` : '';
  if (without) return;
  files.value = read.map(f => ({ path: f.path, bytes: f.bytes! }));
  main.value = all[0] ?? '';
}

async function choose(folder: boolean, more = false) {
  const list = await platform.chooseSchemas(folder);
  if (!list) return;
  wrong.value = '';
  const before = more ? files.value : [], twice = list.find(f => before.some(b => b.path === f.path));
  if (!list.length) { wrong.value = 'There are no schema files in this folder'; return; }
  if (twice) { wrong.value = `${twice.path} is there already. Files with the same name can only be told apart when their folder is chosen.`; return; }
  try {
    checkFiles([...before.map(f => ({ path: f.path, size: f.bytes.length })), ...list]);
    const read = await Promise.all(list.map(async f => ({ path: f.path, loose: f.loose, bytes: await f.bytes() })));
    if (!more) { chosen.value = undefined; ownPath.value = undefined; main.value = read.length === 1 ? read[0].path : ''; answer.value = undefined; }
    files.value = [...before, ...read];
  } catch (e) { wrong.value = (e as Error).message; }
}
watch(main, m => { chosen.value = undefined; kind.value = ''; picked.value = {}; same.value = {}; answers.value = {}; name.value = fileName(m).replace(/(\.schema)?\.[^.]*$/, ''); });
/** The links of the schema, or why they cannot be used. */
const linked = computed(() => { const s = base.value, [at] = s ? linksOf(s) ?? [] : []; return !s || at === undefined ? undefined : readCompanion(session.project.value!.source.parse(at), s.doc); });
const known = () => linked.value && !('problem' in linked.value) ? linked.value : undefined;
function run(wait = 0) {
  refused.value = '';
  if (!main.value) return void work.clear();
  work.start(() => platform.convert.importSchema({ files: files.value, main: main.value, chosen: chosen.value, used: [...usedIds(session.project.value!), ...newer && known() ? Object.keys(placesIn(known()!)) : []], version: kind.value || undefined, picked: picked.value, ...(looking || connecting) && base.value && readingOf(known(), base.value.doc) }), wait);
}
watch([files, main, kind, picked], () => run());
function pick(key: string, value: string) { const { [key]: _, ...rest } = picked.value; picked.value = value === '' ? rest : { ...rest, [key]: Number(value) }; }
// Of a newer version, the definitions that the schema already has are taken over first. The original itself is compared with what was taken from it.
watch(answer, a => {
  if (!a?.choices.length || chosen.value || !base.value) return;
  const from = known(), took = from && (!newer || from.import.chosen) && new Set(from.import.chosen ?? a.choices.map(c => c.key)), names = new Set(base.value.doc.definitions.map(d => d.name)), first = a.choices.filter(c => took?.has(c.key) || ((newer || !took) && names.has(c.label))).map(c => c.key);
  if (first.length && first.length < a.choices.length) chosen.value = first;
});
watch(chosen, c => { if (c) run(200); });

const SHOWN = 300, choices = computed(() => answer.value?.choices ?? []), matching = computed(() => choices.value.filter(c => c.label.toLowerCase().includes(filter.value.trim().toLowerCase())));
const taken = computed(() => new Set(chosen.value ?? choices.value.map(c => c.key)));
const toggle = (key: string) => { chosen.value = choices.value.map(c => c.key).filter(k => taken.value.has(k) !== (k === key)); };
const missing = computed(() => answer.value?.needs.filter(n => !n.found) ?? []);

// ---- another version of the same schema ----
/** The new version by its own IDs, which are only made for this look at it. */
const made = computed(() => { const definitions = answer.value?.conversion.result; return definitions && base.value ? new SchemaModel({ id: '', version: '', definitions }) : undefined; });
const named = (m: SchemaModel, id: string) => { const key = m.own(id); return key && m.trail(key); };
/** What was decided, as long as it still means the same thing. Taking over something else can give an ID to another field. */
const still = computed(() => Object.fromEntries(Object.entries(same.value).filter(([, n]) => made.value && named(made.value, n.id) === n.at).map(([o, n]) => [o, n.id])));
/** Why changes made by hand cannot be kept. */
const without = computed(() => {
  const s = base.value, c = linked.value, format = answer.value?.format;
  if (!newer || !s || !format) return undefined;
  if (!c) return { connect: true, text: 'This schema has no links to an original, so it is not known what was changed by hand' };
  if ('problem' in c) return { connect: true, text: c.problem.replace(/\.$/, '') };
  return s.doc.source?.format === format.id ? undefined : { connect: false, text: 'The new file has another format than the original of this schema, so the two cannot be brought together' };
});
const answers = shallowRef<Choices>({}), away = computed(() => session.active.value?.id !== doc.id);
function decideOn(a: Ask, choice: Choice) { answers.value = { ...answers.value, [a.key]: { choice, for: a.for } }; }
/** The new file with the changes made by hand. While another tab is open, the last one stays. */
let last: NewerVersion | undefined;
const merge = computed(() => {
  const s = base.value, a = answer.value, c = known();
  if (away.value && last) return last;
  return last = newer && s && c && a?.conversion.result && !without.value ? newerVersion(s.doc, c, { definitions: a.conversion.result, links: a.links }, still.value, answers.value) : undefined;
});
/** From the IDs of the new file to the ones that they get. */
const ids = computed(() => merge.value?.ids ?? comparison.value?.ids);
const comparison = computed(() => {
  const now = base.value?.doc.definitions, next = answer.value?.conversion.result;
  return merge.value ? merge.value.difference : !now || !next ? undefined : looking ? compareVersions(next, now) : compareVersions(now, next, still.value);
});
/** An original comes before the schema, so what is different is said from there. */
const told = computed(() => {
  const c = comparison.value, next = answer.value?.conversion.result, now = base.value?.doc.definitions;
  return !connecting || !c || !next || !now ? c : { ...c, different: compareVersions(withIds(next, id => c.ids.get(id) ?? id), now, Object.fromEntries([...c.ids.values()].map(id => [id, id]))).different };
});
const used = computed(() => base.value && !looking && !connecting ? usedIn(session.project.value!, doc.path) : new Map<string, SchemaUser[]>());
/** What they do with it, and the ones that only lead through it. */
const users = (id: string): SchemaUser[] => { const exact = schemaUsers(session.project.value!, doc.path, id); return [...exact, ...(used.value.get(id) ?? []).filter(u => !exact.some(x => x.path === u.path && x.mapping === u.mapping))]; };
/** What is gone although something uses it has to be confirmed with everything else. */
const conversion = computed((): Conversion<unknown> | undefined => {
  const a = answer.value?.conversion, c = comparison.value;
  if (!a || !c || looking) return a;
  const mapped = a.notes.map(n => n.udm ? { ...n, udm: { definition: at(n.udm.definition), ...n.udm.element !== undefined && { element: at(n.udm.element) } } } : n);
  if (connecting) return { ...a, notes: mapped };
  const lost = [...c.unclear, ...c.gone].filter(t => used.value.has(t.id)).map((t): Note => ({ outcome: 'lost', code: 'gone', text: 'Mappings or integrations use it, and the new version has nothing that is certain to be the same', significant: true, at: t.at }));
  const moved = c.different.filter(t => t.moved && used.value.has(t.id)).map((t): Note => ({ outcome: 'approximated', code: 'moved', text: 'It is in another place, so mappings that use it have to be corrected for the new version', significant: true, at: t.at, udm: { definition: '', element: t.id } }));
  return { ...a, notes: [...lost, ...moved, ...mapped] };
});
const at = (id: string) => looking ? id : ids.value?.get(id) ?? id;
const decided = computed(() => {
  const c = comparison.value, now = new Map(c && [...ids.value!].map(([n, o]) => [o, n])), before = base.value && new SchemaModel(base.value.doc);
  return !before ? [] : Object.entries(still.value).filter(([o, n]) => now.get(o) === n).map(([o]) => ({ id: o, was: named(before, o) ?? o, now: same.value[o].at }));
});
function decide(id: string, now: string | undefined) { const { [id]: _, ...rest } = same.value; const at = now && made.value && named(made.value, now); same.value = now && at ? { ...rest, [id]: { id: now, at } } : rest; }

/** Examples come from real messages more often than anybody wants. So the report counts them. */
const examples = computed(() => (answer.value?.conversion.result ?? []).flatMap(d => allParts(d.type)).filter(e => e.examples?.length).length);

// ---- the result, in the tree of the Schema Editor ----
const model = computed(() => { const definitions = (looking ? undefined : merge.value?.definitions ?? comparison.value?.definitions) ?? answer.value?.conversion.result; return definitions && new SchemaModel({ id: 'preview', version: '', definitions }); });
const roots = computed(() => model.value?.structure() ?? []), expanded = ref<string[]>([]), selected = ref<string>();
watch(roots, r => { if (!expanded.value.some(k => r.some(n => n.key === k))) expanded.value = r.length === 1 ? [r[0].key] : []; selected.value = undefined; });
const marks = computed(() => {
  const all = new Map<string, Set<string>>();
  for (const n of conversion.value?.notes ?? []) if (n.udm) { const id = n.udm.element ?? n.udm.definition; all.set(id, (all.get(id) ?? new Set()).add(n.outcome)); }
  return all;
});
/** A field also has the marks of the definitions behind it that have no row of their own. */
const marksOf = (node: TreeNode) => { const item = model.value?.item(node.key); return item ? [...new Set([item.element?.id ?? item.definition.id, ...item.types.map(d => d.id)].flatMap(id => [...marks.value.get(id) ?? []]))].sort() : []; };
const info = (node: TreeNode) => ({ notes: marksOf(node) });
async function go(n: Note) {
  const key = model.value?.find(n.udm!.element ?? n.udm!.definition);
  if (!key) return;
  selected.value = key;
  await tree.value?.reveal(key, key.split('/').slice(1).map((_, i) => key.split('/').slice(0, i + 1).join('/')));
}

// ---- interfaces from the operations ----
const integrations = computed(() => session.project.value?.units.flatMap(u => u.integration ?? []) ?? []);
/** Where the interfaces go: the place of an integration, and the key of a system in it or nothing for a new one. */
const system = ref(''), newSystem = ref<string>(), systemName = computed({ get: () => newSystem.value ?? name.value, set: v => { newSystem.value = v; } });
const into = computed(() => { if (!system.value) return undefined; const [at, id] = JSON.parse(system.value) as [string, string?], doc = integrations.value.find(i => i.path === at)?.doc; return doc && { path: at, id, system: doc.systems.find(s => s.id === id) }; });
const operations = computed(() => base.value ? [] : answer.value?.operations ?? []), there = computed(() => operations.value.filter(o => offers(into.value?.system, o)).length);

// ---- adding it to the project ----
/** What is only on one side, when a schema is connected with its original. */
const apart = computed(() => { const c = comparison.value; return connecting && c ? c.unclear.length + c.gone.length + c.added.length : 0; }), sure = ref(false);
watch(comparison, () => { sure.value = false; });
/** Why it cannot be imported yet. It is beside the button. */
const reason = computed(() => {
  const a = answer.value, c = conversion.value;
  return !a || !c || busy.value ? 'Not read yet' : isBlocked(c) ? `It cannot be ${connecting ? 'connected' : 'imported'}: see what is blocking` : merge.value?.problem ? 'It cannot be imported' : merge.value?.open ? `Answer ${merge.value.open === 1 ? '1 question' : `${merge.value.open.toLocaleString('en')} questions`} first` : connecting ? (apart.value && !sure.value ? 'Confirm what is not connected first' : '') : toConfirm(c, true).length && !seen.value ? 'Confirm the differences first' : '';
});
async function submit() {
  const a = answer.value;
  if (reason.value || !a?.conversion.result) return;
  const bytes = new Map(files.value.map(f => [f.path, f.bytes]));
  const originals = a.originals.map(o => ({ ...o, bytes: bytes.get(o.file)! })), links = { links: a.links, definitions: a.conversion.result, import: { chosen: [...taken.value], ...a.reading !== undefined && { reading: a.reading }, ...kind.value && { version: kind.value }, ...Object.keys(picked.value).length && { picked: picked.value } } };
  if (connecting) {
    const c = connectedSchema(session.project.value!, { path: doc.path, format: a.format!.id, originals, links, ids: comparison.value!.ids });
    refused.value = 'refused' in c ? c.refused : '';
    if ('refused' in c) return;
    session.openDoc('schema', doc.path);
    if (await session.applyFile(session.active.value!, c.edit)) { session.closeDoc(doc.id); await nextTick(); document.getElementById(`tab-${session.docs.active}`)?.focus(); }
    return;
  }
  const c = importedSchema(session.project.value!, { name: name.value, file: path.value.trim(), format: a.format!.id, definitions: merge.value?.definitions ?? comparison.value?.definitions ?? a.conversion.result, originals, links, ids: ids.value, newer: base.value && { path: doc.path, version: version.value } });
  const to = into.value, all = 'refused' in c || !to || !operations.value.length ? c : withInterfaces(session.project.value!, c.edit, to.path, to.id ? { system: to.id } : { name: systemName.value }, operations.value);
  refused.value = 'refused' in all ? all.refused : '';
  if (!('refused' in all) && await session.create('schema', all.edit)) { session.closeDoc(doc.id); await nextTick(); document.getElementById(`tab-${session.docs.active}`)?.focus(); }
}
</script>
<template>
  <div class="convert">
    <div class="bar"><h1 class="cut">{{ looking || connecting || (base && !main) ? session.titleOf(doc) : main ? `Import: ${fileName(main)}` : 'Import schema' }}</h1><span v-if="answer?.format" class="muted">{{ answer.format.label }}</span><span v-if="base && !looking && !connecting" class="muted">A newer version of {{ base.doc.name ?? base.path }} {{ base.doc.version }}</span></div>
    <section class="files" aria-label="Files">
      <p v-if="connecting">The import is made again, and what it gives is compared with the schema as it is now. The schema stays as it is. It only gets to know where each field comes from.</p>
      <p v-if="!files.length && !given">Choose a schema file and the files that it refers to, or the folder that contains them. Nothing is uploaded or downloaded.</p>
      <p v-if="looking">The report is made again from the original, and what it gives is compared with the schema as it is now.</p>
      <div v-if="given" class="line"><button ref="first" class="bordered" @click="originals">Read again</button><span v-if="busy" class="muted" role="status">Reading…</span></div>
      <div v-else class="line">
        <button ref="first" class="bordered" @click="choose(false)">{{ files.length ? 'Other files' : 'Choose files' }}</button>
        <button class="bordered" @click="choose(true)">{{ files.length ? 'Other folder' : 'Choose a folder' }}</button>
        <template v-if="files.length > 1"><label for="import-main">Main file</label><select id="import-main" v-model="main"><option value="" disabled>Choose the main file</option><option v-for="f in files" :key="f.path">{{ f.path }}</option></select></template>
        <span v-if="busy" class="muted" role="status">Reading…</span><button v-if="busy" class="bordered" @click="work.cancel()">Stop</button>
      </div>
      <div v-if="answer?.versions" class="line"><label for="import-kind">Version of {{ answer.format?.label }}</label><select id="import-kind" v-model="kind"><option value="" disabled>Choose the version</option><option v-for="v in answer.versions" :key="v.key" :value="v.key">{{ v.label }}</option></select><span class="muted">The file does not say it.</span></div>
      <p v-if="wrong" class="wrong" role="alert">{{ wrong }}</p>
      <p v-if="problem" role="alert"><span class="wrong">{{ problem }}</span> <button class="bordered" @click="run()">Try again</button></p>
      <template v-if="missing.length">
        <ul aria-label="Missing files"><li v-for="n in missing.slice(0, 20)" :key="n.from + n.reference"><strong>{{ n.reference }}</strong> is needed by {{ n.from }} and not there</li><li v-if="missing.length > 20">and {{ missing.length - 20 }} more</li></ul>
        <button class="bordered" @click="choose(false, true)">Add files</button>
      </template>
      <p v-if="answer?.unused.length && !given && files.length <= 20" class="muted">Not used, and not kept: {{ answer.unused.join(', ') }}</p>
    </section>
    <template v-if="answer">
      <div class="area">
        <section class="choices" aria-label="Take over">
          <h2>Take over</h2>
          <div class="line"><input v-model="filter" type="search" placeholder="Filter" aria-label="Filter what to take over" /><button class="bordered" @click="chosen = choices.map(c => c.key)">All</button><button class="bordered" @click="chosen = []">None</button></div>
          <ul>
            <li v-for="c in matching.slice(0, SHOWN)" :key="c.key"><label><input type="checkbox" :checked="taken.has(c.key)" @change="toggle(c.key)" /><span class="cut" :title="c.label">{{ c.label }}</span></label></li>
            <li v-if="matching.length > SHOWN" class="muted">and {{ matching.length - SHOWN }} more. Use the filter to find them.</li>
          </ul>
        </section>
        <div class="preview">
          <TreePanel v-if="roots.length" ref="tree" v-model:expanded="expanded" :roots :label="looking || connecting ? 'Original' : 'Result'" :selected :info @select="selected = $event.key">
            <template #action="{ node }"><span v-for="m in marksOf(node)" :key="m" class="mark" :data-mark="m" aria-hidden="true" /></template>
          </TreePanel>
          <p v-else class="muted none">There is no result to show</p>
        </div>
      </div>
      <div class="results">
        <VersionChanges v-if="told && base" :comparison="told" :used :users :decided :fixed="looking" :connecting :title="looking || connecting ? `The original compared with ${base.doc.name ?? base.path} ${base.doc.version}` : `Compared with ${base.doc.name ?? base.path} ${base.doc.version}`" @decide="decide" @user="session.showUser" :lost="merge?.lost">
          <template v-if="without">
            <p><span class="warn">{{ without.text }}. Your changes are not kept.</span> Only "sensitive" stays, and descriptions and examples that the new file does not have.</p>
            <p v-if="without.connect">To keep your changes, connect the schema first, and then import the newer version again. <button class="bordered" @click="session.openDoc('connect', doc.path)">Connect with the original</button></p>
          </template>
          <template v-if="merge">
            <p v-if="merge.problem" class="wrong" role="alert">{{ merge.problem }}.</p>
            <ConversionQuestions :asks="merge.asks" source="new file" :used :users @choose="decideOn" @user="session.showUser" />
            <p v-if="merge.open">Until everything is answered, the lists below and the result show those places as the schema has them now. This is not an answer.</p>
            <KeptChanges :merge />
          </template>
        </VersionChanges>
        <p v-if="examples && !looking && !connecting" class="examples">{{ examples === 1 ? '1 field has examples. They are' : `${examples.toLocaleString('en')} fields have examples. They are` }} taken over into the schema. Examples can contain personal data, so look at them before the schema is shared.</p>
        <ConversionReport v-model:seen="seen" :conversion="conversion ?? answer.conversion" :fixed="looking" :known="connecting" :kept="!looking" :linked="n => Boolean(n.udm && model)" @go="go" @pick="pick" />
      </div>
      <form v-if="!looking" class="foot" @submit.prevent="submit">
        <label v-if="connecting && apart" class="sure"><input v-model="sure" type="checkbox" /> I have seen {{ apart === 1 ? 'the one that is' : `the ${apart.toLocaleString('en')} that are` }} only on one side, or not clear</label>
        <template v-if="connecting" /><template v-else-if="base"><label for="import-version">New version</label><input id="import-version" v-model="version" class="number" type="text" autocomplete="off" spellcheck="false" /></template>
        <template v-else><label for="import-name">Name</label><input id="import-name" v-model="name" type="text" autocomplete="off" spellcheck="false" /></template>
        <template v-if="!connecting"><label for="import-path">New file</label><input id="import-path" v-model="path" class="path" type="text" autocomplete="off" spellcheck="false" /></template>
        <div v-if="operations.length && integrations.length" class="line interfaces">
          <label for="import-system">{{ operations.length === 1 ? 'Add the operation' : `Add the ${operations.length} operations` }} as {{ operations.length === 1 ? 'an interface' : 'interfaces' }} of</label>
          <select id="import-system" v-model="system"><option value="">No system</option><optgroup v-for="i in integrations" :key="i.path" :label="i.doc.name ?? i.path"><option v-for="s in i.doc.systems" :key="s.id" :value="JSON.stringify([i.path, s.id])">{{ s.name }}</option><option :value="JSON.stringify([i.path])">A new system</option></optgroup></select>
          <template v-if="into && !into.id"><label for="import-system-name">Name of the system</label><input id="import-system-name" v-model="systemName" type="text" autocomplete="off" spellcheck="false" /></template>
          <span v-if="there" class="muted" role="status">{{ there === operations.length ? 'It has all of them already.' : `It has ${there} of them already. ${there === 1 ? 'It stays' : 'They stay'} as ${there === 1 ? 'it is' : 'they are'}.` }}</span>
        </div>
        <button class="bordered" type="submit" :disabled="Boolean(reason)" :aria-describedby="reason ? 'import-reason' : undefined">{{ connecting ? 'Connect' : 'Import' }}</button>
        <button class="bordered" type="button" @click="session.closeDoc(doc.id)">Cancel</button>
        <span v-if="reason" id="import-reason" class="muted">{{ reason }}</span>
        <p v-if="refused" class="wrong" role="alert">{{ refused }}</p>
        <p v-if="connecting" class="muted note">A file with the links is added beside the schema{{ given ? '' : `, and the ${answer.originals.length === 1 ? 'original in a folder of its own' : 'originals in a folder of their own'}` }}. The files are written when you save. No mapping changes.</p>
        <p v-else class="muted note">{{ answer.originals.length === 1 ? 'The original is kept unchanged beside the new file, and stays' : `The ${answer.originals.length} originals are kept unchanged beside the new file, and stay` }} the authority for everything in the report. The files are written when you save.<template v-if="base"> Mappings stay with version {{ base.doc.version }} until you choose the new one in About this mapping.</template></p>
      </form>
    </template>
  </div>
</template>
<style scoped>
@import './convert.css';
.warn { color: var(--warning); }
.files { display: grid; gap: 6px; justify-items: start; padding: 8px var(--edge); border-bottom: 1px solid var(--line); max-height: 30%; overflow: auto; flex: none; }
.files ul { list-style: none; }
.choices { display: flex; flex-direction: column; gap: 6px; width: 260px; flex: none; padding: 8px 0 0 var(--edge); border-right: 1px solid var(--line); }
.choices .line { padding-right: var(--edge); flex-wrap: nowrap; }
.choices input[type='search'] { flex: 1; min-width: 0; }
.choices ul { overflow: auto; flex: 1; min-height: 0; list-style: none; padding-bottom: 6px; }
.choices label { display: flex; align-items: center; gap: 6px; min-height: var(--control-height); }
.preview { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.none { padding: var(--edge); }
/* Drawn by the style, because the row says the same in words. */
.mark::before { content: attr(data-mark); }
.mark { font-size: var(--text-small); color: var(--warning); padding-left: 8px; }
.number { width: 80px; }
.sure { display: inline-flex; align-items: center; gap: 6px; }
.interfaces { flex-basis: 100%; }
.path { width: min(420px, 40vw); }
.examples { padding: 8px var(--edge) 0; }
.note { flex-basis: 100%; font-size: var(--text-small); }
</style>
