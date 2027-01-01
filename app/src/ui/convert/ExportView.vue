<script setup lang="ts">
// A schema as a copy for somebody else: its original, or a new file in any format. The project does not change. One of
// the two never takes the place of the other: what is not possible is said.
import { computed, nextTick, ref, useTemplateRef, onMounted, watch } from 'vue';
import { companionText } from '../../domain/convert/companion';
import { older } from '../../domain/convert/reread';
import { optionText, resolved, rewritten, undone } from '../../domain/convert/decide';
import type { Option } from '../../domain/convert/update';
import { readable } from '../../domain/convert/bytes';
import { zip } from '../../domain/convert/zip';
import { pathName } from '../../domain/create';
import { adapters as all } from '../../domain/convert/convert';
import { namespaceOf } from '../../domain/convert/xsd';
import type { FormatId } from '../../domain/convert/adapter';
import { isBlocked, type Conversion } from '../../domain/convert/report';
import { fileName, linksOf, originalsOf } from '../../domain/project';
import type { Row, UpdateAnswer } from '../../domain/convert/update';
import { docId, useSession, type Doc } from '../session';
import Icon from '../Icon.vue';
import { operationsOf } from '../../domain/convert/openapiPlaces';
import ApiUses from './ApiUses.vue';
import ChangedFiles from './ChangedFiles.vue';
import ChangeForAll from './ChangeForAll.vue';
import ConversionReport from './ConversionReport.vue';
import DecisionList from './DecisionList.vue';
import NotInFile from './NotInFile.vue';
import { changesText, neighbours, othersState, relative, useOnlyOriginal, useOriginal } from './original';
import type { Job } from '../../platform/convert';
import type { Beside } from '../../domain/convert/together';
import { useWork } from './work';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), { platform } = session, first = useTemplateRef('first'), chosen = useTemplateRef('chosen');
const schema = computed(() => session.project.value?.schemas.find(s => s.path === doc.path)), named = computed(() => schema.value?.doc.definitions.filter(d => d.name) ?? []);
// JSON Schema is the first one, because it needs no other decision.
const adapters = all.toReversed();
const original = computed(() => schema.value && originalsOf(schema.value)[0]);
const format = ref<FormatId>(adapters[0].id), start = ref(''), seen = ref(false), yaml = ref(false);
const namespace = ref(schema.value?.doc.source?.format === 'xsd' ? namespaceOf(session.project.value?.files.get(original.value ?? '')?.text ?? '') : '');
/** The original with the changes of UDM, or a file that is made only from UDM. */
const originals = computed(() => schema.value ? originalsOf(schema.value) : []), way = ref<'original' | 'other'>(originals.value.length && linksOf(schema.value!) ? 'original' : 'other'), updating = computed(() => way.value === 'original' && originals.value.length > 0);
const work = useWork<Conversion<string>>(first), { answer, busy, problem } = work;
onMounted(() => (updating.value ? chosen.value : first.value)?.focus());
watch(named, all => { if (!all.some(d => d.id === start.value)) start.value = ''; });
const away = computed(() => session.active.value?.id !== doc.id);
let made = '';
function run() { const s = schema.value; if (s) work.start(() => platform.convert.exportSchema({ format: format.value, doc: s.doc, start: start.value || undefined, namespace: namespace.value, yaml: yaml.value })); }
// Only while it is in front, and only when something is different. The text decides, because every change reads the project again.
watch([() => session.project.value?.files.get(doc.path)?.text, format, start, namespace, yaml, away, updating], () => {
  const now = [session.project.value?.files.get(doc.path)?.text, format.value, start.value, format.value === 'xsd' && namespace.value, format.value === 'openapi' && yaml.value].join('\n');
  if (away.value || updating.value || now === made) return;
  made = now;
  run();
}, { immediate: true });

const LINES = 5000, text = computed(() => answer.value?.result);
const shown = computed(() => { const all = text.value?.split('\n') ?? []; return { text: all.length > LINES ? all.slice(0, LINES).join('\n') : text.value, more: Math.max(0, all.length - LINES) }; });
// What the original says and a new file cannot, because UDM does not have it.
const source = useOriginal(session, () => !updating.value && !away.value && originals.value.length ? doc.path : undefined), said = useOnlyOriginal(session, doc.path, source);
// ---- the original ----
const link = useOriginal(session, () => updating.value && !away.value ? doc.path : undefined), shownFile = ref(0);
/** The files with their places relative to each other, so that the references between them work. */
const files = computed(() => link.value.state === 'connected' ? relative(link.value.files) : []);
/** What would have to be written into the original. What only UDM has does not. */
const waiting = computed(() => link.value.state === 'connected' ? link.value.changes.filter(c => !c.own) : []), onlyUdm = computed(() => link.value.state === 'connected' ? link.value.changes.length - waiting.value.length : 0);
// The original with the changes is made in the background, and only while it is in front.
const update = useWork<UpdateAnswer>(chosen);
watch([() => session.project.value?.files.get(doc.path)?.text, files, () => updating.value && !away.value ? othersState(session, doc.path) : ''], () => {
  const s = schema.value, l = link.value;
  if (!s || l.state !== 'connected' || !waiting.value.length) { update.clear(); return; }
  remake();
}, { immediate: true });
function remake() { const s = schema.value, l = link.value; if (s && l.state === 'connected') { shownFile.value = -1; update.start(() => {
  // The other schemas are read first, and this can be stopped too.
  let job: Job<UpdateAnswer> | undefined, over = false;
  const mine = files.value, done = neighbours(session, doc.path, mine).then(others => over ? new Promise<never>(() => {}) : (job = platform.convert.updateOriginal({ doc: s.doc, companion: l.companion, files: mine, others })).done);
  return { done, stop: () => { over = true; job?.stop(); } };
}); } }
const some = (all: string[]) => all.length > 5 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ');
/** What another schema has to do with the same original. Each sentence follows its name. */
const aboutOther = (o: Beside) => [
  ...o.sameSchema ? [`(${session.project.value?.schemas.find(s => s.path === o.path)?.doc.version}) is another version of this schema. Its changes were not compared with these, and are not in this export.`] : o.files.length ? [`comes from ${o.files.length === 1 ? o.files[0] : `${o.files.length} of the same files`} too. ${o.conflicts.length ? 'Both cannot count:' : o.changes ? `Its ${o.changes === 1 ? 'change is' : `${o.changes.toLocaleString('en')} changes are`} not in this export. Each schema is exported by itself, and nothing puts the two results together.` : 'It has no changes.'}`] : [],
  ...o.unlike ? [`has ${o.unlike.length === 1 ? 'a file' : 'files'} with the same name and another content: ${some(o.unlike)}. This could be another version of the same original. It was not compared, and nothing of it is in this export.`] : [],
].toReversed();
const beside = computed(() => update.busy.value ? [] : update.answer.value?.others ?? []), clash = computed(() => beside.value.some(o => o.conflicts.length));
/** The files to save: the originals, or the originals with the changes. */
const results = computed((): NonNullable<UpdateAnswer['files']> => link.value.state !== 'connected' ? [] : !waiting.value.length ? files.value : update.busy.value ? [] : update.answer.value?.files ?? []);
const ready = computed(() => results.value.length > 0), changed = computed(() => results.value.filter(f => f.hunks));
/** Each file that is written, also if another schema stands against it. */
const planned = computed(() => update.busy.value ? [] : update.answer.value?.files ?? update.answer.value?.planned ?? []);
const unchecked = computed(() => update.answer.value?.unchecked);
const pieces = computed(() => planned.value.flatMap(f => (f.hunks ?? []).map(h => ({ path: f.path, ...h }))));
const groups = computed(() => { const rows = update.busy.value ? [] : update.answer.value?.rows ?? []; return ([['conflict', 'Conflict', 'a rule of the original stands against it'], ['unsupported', 'Not possible', 'it cannot be written into the original'], ['confirm', 'To confirm', schema.value?.doc.source?.format === 'xsd' ? 'it can be written, and it is shared, a name or part of a rule' : 'it can be written, and operations of the API use it'], ['updated', ready.value ? 'Updated' : unchecked.value ? 'Not certain yet' : 'No problem', ready.value ? 'written into the original' : clash.value ? 'nothing in the original stands against it, but another schema does' : unchecked.value ? 'nothing stands against it so far, but not everything could be checked' : 'it could be written, but only together with the others']] as const).map(([state, title, about]) => ({ state, title, about, rows: rows.filter(r => r.state === state) })).filter(g => g.rows.length); });
const linesOf = (r: Row['reasons'][number]) => r.file ? ` (${[r.file, ...r.line ? [`line ${r.line}`] : []].join(', ')})` : '';
const file = computed(() => { const f = results.value[Math.max(0, shownFile.value)] ?? results.value[0], all = f ? readable(f.bytes).split('\n') : []; return f && { text: all.slice(0, LINES).join('\n'), more: Math.max(0, all.length - LINES) }; });
const why = computed(() => link.value.state === 'reading' ? 'Not ready yet' : link.value.state === 'apart' ? 'It is not connected with its original' : !waiting.value.length ? '' : update.busy.value ? 'Not ready yet' : ready.value ? '' : 'It cannot be exported: see the report');
const originalLabel = computed(() => { const of = adapters.find(a => a.id === schema.value?.doc.source?.format)?.label ?? 'original', n = originals.value.length; return `Updated original: ${of}, ${n} ${n === 1 ? 'file' : 'files'}${changed.value.length ? `, ${changed.value.length} changed` : ''}`; });
const originalTarget = computed(() => { const d = schema.value?.doc; return files.value.length === 1 ? files.value[0].path : `${pathName(d?.name ?? '') || 'schema'}-${d?.version}.zip`; });
function saveOriginal() {
  if (why.value) return;
  platform.download(originalTarget.value, results.value.length === 1 ? results.value[0].bytes : zip(results.value));
  session.told.value = `${originalTarget.value} was given to the browser as a download`;
}

// ---- deciding a conflict ----
/** Where an original is in the project. The report has only its place relative to the others. */
const inProject = (file: string) => link.value.state === 'connected' ? link.value.files[files.value.findIndex(f => f.path === file)]?.path : undefined;
const showLine = (file: string, line?: number) => { const at = inProject(file); if (at !== undefined) session.showLine(at, line); };
const labelOf = (c: Row, o: Option) => c.state === 'confirm' && o.impact ? o.impact.media ? 'Choose the types of the content and confirm' : o.impact.xsd ? 'Look at what it affects and confirm' : 'Look at the operations and confirm' : optionText(o);
/** The one whose consequences are shown. Nothing happens before "Apply". */
const open = ref<string>(), heading = useTemplateRef('heading');
let tried = '';
// Coming back from another tab makes the same answer again. What was open stays open then.
watch(() => update.answer.value, a => { const now = JSON.stringify(a?.rows); if (a && now !== tried) { open.value = undefined; tried = now; } });
const back = () => nextTick(() => heading.value?.focus());
async function apply(row: Row, o: Option) {
  const s = schema.value, l = link.value, [links] = s ? linksOf(s) ?? [] : [];
  if (!s || l.state !== 'connected' || links === undefined) return;
  const doc = o.choice === 'undo' ? undone(s.doc, l.companion, new Set([row.id])) : undefined, next = o.choice === 'undo' ? doc && { doc, companion: undefined } : resolved(s.doc, l.companion, row.id, { ...o, choice: o.choice });
  if (!next) return;
  const edit = { path: s.path, text: rewritten(session.project.value!.files.get(s.path)!.text!, next.doc), label: o.choice === 'undo' ? `return of ${row.at} to the import` : `decision about ${row.at}`, ...next.companion && { also: [{ path: links, text: companionText(next.companion) }] } };
  if (!await session.applyFile({ id: docId('schema', s.path), kind: 'schema', path: s.path }, edit)) return;
  open.value = undefined;
  session.told.value = o.choice === 'undo' ? `${row.at} is as in the import again. Undo in the schema brings the change back.` : `${row.at}: decided. Undo in the schema takes it back.`;
  await back();
}

const reason = computed(() => !answer.value || busy.value ? 'Not ready yet' : isBlocked(answer.value) ? 'It cannot be exported: see what is blocking' : answer.value.notes.some(n => n.significant) && !seen.value ? 'Confirm the differences first' : '');
const target = computed(() => { const d = schema.value?.doc; return d && `${pathName(d.name ?? '') || 'schema'}-${d.version}.generated.${format.value === 'openapi' && yaml.value ? 'openapi.yaml' : adapters.find(a => a.id === format.value)!.ending}`; });
function save() {
  if (reason.value || text.value === undefined) return;
  platform.download(target.value!, text.value);
  session.told.value = `${target.value} was given to the browser as a download`;
}
</script>
<template>
  <div class="convert">
    <div class="bar">
      <h1 class="cut">{{ session.titleOf(doc) }}</h1><span class="muted">Schema {{ schema?.doc.version }}</span>
    </div>
    <section class="options" aria-label="What to export">
      <fieldset v-if="originals.length" class="ways">
        <legend class="hidden">What to export</legend>
        <label><input ref="chosen" v-model="way" type="radio" :name="`way-${doc.id}`" value="original" /> {{ originalLabel }}</label>
        <label><input v-model="way" type="radio" :name="`way-${doc.id}`" value="other" /> Another format</label>
      </fieldset>
      <template v-if="updating">
        <div v-if="ready && (files.length > 1 || changed.length) || update.busy.value" class="line">
          <template v-if="ready"><label for="export-file">Show</label><select id="export-file" v-model.number="shownFile"><option v-if="changed.length" :value="-1">Only what changed</option><option v-for="(f, i) in results" :key="f.path" :value="i">{{ f.path }}{{ f.hunks ? ' (changed)' : '' }}</option></select></template>
          <template v-if="update.busy.value"><span class="muted" role="status">Writing the changes…</span><button class="bordered" @click="update.cancel()">Stop</button></template>
        </div>
        <p>All of the original, with everything that UDM cannot say. Only what you changed since the import is different.</p>
        <p v-if="update.problem.value" role="alert"><span class="wrong">{{ update.problem.value }}</span> <button class="bordered" @click="remake">Try again</button></p>
      </template>
      <template v-else>
      <div class="line">
        <label for="export-format">Format</label><select id="export-format" ref="first" v-model="format"><option v-for="a in adapters" :key="a.id" :value="a.id">{{ a.label }}{{ originals.length && a.id === schema?.doc.source?.format ? ', made new from UDM' : '' }}</option></select>
        <label for="export-start">Start with</label><select id="export-start" v-model="start"><option value="">All definitions</option><option v-for="d in named" :key="d.id" :value="d.id">{{ d.name }}</option></select>
        <template v-if="format === 'openapi'"><label for="export-yaml">Written as</label><select id="export-yaml" v-model="yaml"><option :value="false">JSON</option><option :value="true">YAML</option></select></template>
        <span v-if="format === 'xsd'" class="pair"><label for="export-namespace">Namespace</label><input id="export-namespace" v-model="namespace" type="text" spellcheck="false" autocomplete="off" aria-describedby="export-about"></span>
        <span v-if="busy" class="muted" role="status">Converting…</span><button v-if="busy" class="bordered" @click="work.cancel()">Stop</button>
      </div>
      <p v-if="format === 'xsd'" id="export-about">All elements get this one namespace. Without one, they have none.</p>
      <p v-if="format === 'openapi'">The file has only the schemas. It describes no interface.</p>
      <p v-if="original">This schema was imported from {{ fileName(original) }}. That file stays the authority. The export does not contain what the import lost, and the file is not used.</p>
      <p v-if="problem" role="alert"><span class="wrong">{{ problem }}</span> <button class="bordered" @click="run">Try again</button></p>
      </template>
    </section>
    <template v-if="updating">
      <div class="area text">
        <div v-if="clash && pieces.length || ready && changed.length && shownFile < 0" class="pieces" tabindex="0" role="region" :aria-label="clash ? 'What would change' : 'What changed'">
          <section v-for="(h, i) in pieces.slice(0, 500)" :key="i" :aria-label="`${h.path}, line ${h.line}`"><h2>{{ h.path }}, line {{ h.line }}</h2>
            <p v-for="(l, k) in h.old" :key="`o${k}`" class="old"><span class="hidden">Before: </span><span aria-hidden="true">− </span>{{ l }}</p><p v-for="(l, k) in h.now" :key="`n${k}`" class="now"><span class="hidden">Now: </span><span aria-hidden="true">+ </span>{{ l }}</p>
          </section>
          <p v-if="pieces.length > 500" class="muted">and {{ (pieces.length - 500).toLocaleString('en') }} more</p>
        </div>
        <pre v-else-if="file && ready" tabindex="0" role="region" aria-label="Exported schema">{{ file.text }}</pre>
        <p v-else class="muted none">{{ link.state === 'reading' ? 'Reading…' : 'There is no result to show' }}</p>
        <p v-if="file && ready && file.more && !(changed.length && shownFile < 0)" class="muted more">{{ file.more.toLocaleString('en') }} more lines are not shown. The saved file is complete.</p>
      </div>
      <section v-if="link.state !== 'reading'" class="told" aria-label="Report">
        <template v-if="link.state === 'connected'">
          <h2 ref="heading" tabindex="-1">{{ waiting.length ? [changesText(waiting), ...clash ? ['in conflict with another schema'] : [], ...groups.map(g => `${g.rows.length.toLocaleString('en')} ${g.title.toLowerCase()}`)].join(' · ') : 'Nothing is changed' }}</h2>
          <p v-if="!waiting.length">{{ files.length === 1 ? 'The file is the original' : 'The files are the originals' }}, byte for byte.</p>
          <template v-else>
            <p v-if="!update.busy.value && update.answer.value?.problem" class="warn">{{ update.answer.value.problem }} <button class="bordered" @click="session.openDoc('connect', doc.path)">Connect with the original</button></p>
            <p v-if="!update.busy.value && update.answer.value && !ready">{{ clash ? 'No file is made while another schema wants to change the same place of the original in another way. Decide which change counts, and take the other one back in its schema.' : groups.some(g => g.state === 'conflict' || g.state === 'unsupported') ? 'No file is made while one of the changes cannot be written. Take it back or change it in the schema, or choose "Another format".' : `No file is made before each change ${schema?.doc.source?.format === 'xsd' ? 'of a shared part' : 'of the API'} is confirmed.` }}{{ update.answer.value.unfinished ? ' There was no time to try out what could be done about all of them.' : '' }}</p>
            <p v-if="ready" class="muted">The result was read again, and it gives this schema. What only the original says was compared too: {{ (update.answer.value?.facts ?? 0).toLocaleString('en') }} rules, remarks and extensions are as they were, except for what is listed here.{{ schema?.doc.source?.format === 'xsd' ? ' If other files use this original too is not known.' : '' }}</p>
            <section v-if="beside.length" class="beside" aria-label="Other schemas from the same original">
              <template v-for="o in beside" :key="o.path"><p v-for="t in aboutOther(o)" :key="t" :class="{ conflict: o.conflicts.length && t.endsWith(':') }"><button class="link" @click="session.openDoc('schema', o.path)">{{ o.name }}</button> {{ t }}</p>
              <ul v-if="o.conflicts.length" :aria-label="`Conflicts with ${o.name}`"><li v-for="(c, k) in o.conflicts.slice(0, 50)" :key="k"><button class="link" @click="showLine(c.file, c.line)">{{ c.file }}{{ c.line ? `, line ${c.line}` : '' }}</button>: {{ c.text }}.</li><li v-if="o.conflicts.length > 50" class="muted">and {{ (o.conflicts.length - 50).toLocaleString('en') }} more</li></ul></template>
            </section>
            <ChangedFiles v-if="planned.length" :path="doc.path" :files="planned" :rows="update.answer.value?.rows ?? []" :ready="ready" :place="inProject" @show="showLine" />
            <details v-for="g in groups" :key="g.state" :open="g.state !== 'updated' || g.rows.length <= 20 || undefined"><summary><Icon name="chevron" /><strong :class="{ [g.state]: true }">{{ g.title }}: {{ g.rows.length.toLocaleString('en') }}</strong><span class="muted">{{ g.about }}</span></summary>
              <ul><li v-for="(c, i) in g.rows.slice(0, 200)" :key="i"><button v-if="!c.gone && c.id" class="link" @click="session.openDefinition(doc.path, c.id)">{{ c.at }}</button><template v-else>{{ c.at }}</template>: {{ c.text }}
                <ul v-if="c.reasons.length && !update.answer.value?.problem || c.notes.length"><template v-if="!update.answer.value?.problem"><li v-for="(r, k) in c.reasons" :key="k">{{ r.text }}{{ linesOf(r) }}<template v-if="r.also">: {{ r.also.slice(0, 5).join(', ') }}{{ r.also.length > 5 ? ` and ${(r.also.length - 5).toLocaleString('en')} more` : '' }}</template></li></template><li v-for="n in c.notes" :key="n" class="muted">{{ n }}</li></ul>
                <details v-if="c.uses?.length && c.state === 'updated'"><summary><Icon name="chevron" />Used by {{ operationsOf(c.uses).toLocaleString('en') }} {{ operationsOf(c.uses) === 1 ? 'operation' : 'operations' }} of the API</summary><ApiUses :uses="c.uses" :place="inProject" @show="showLine" /></details>
                <div v-if="c.options && !update.answer.value?.problem" class="options-of" role="group" :aria-label="`What can be done about ${c.at}`">
                  <button v-for="(o, k) in c.options" :key="k" class="bordered" :aria-expanded="open === `${g.state} ${i} ${k}`" @click="open = open === `${g.state} ${i} ${k}` ? undefined : `${g.state} ${i} ${k}`">{{ labelOf(c, o) }}…</button>
                </div>
                <template v-for="(o, k) in c.options" :key="k"><ChangeForAll v-if="o.impact && open === `${g.state} ${i} ${k}`" :path="doc.path" :companion="link.companion" :row="c" :option="o" :files="files" :place="inProject" @apply="apply(c, $event)" @cancel="open = undefined; back()" /><section v-else-if="open === `${g.state} ${i} ${k}`" class="would" :aria-label="`What this means: ${optionText(o)}`">
                  <p v-if="o.choice === 'undo'">{{ c.at }} becomes what it was in the import. Other changes stay.</p>
                  <template v-else>
                    <p v-for="n in o.notes" :key="n">{{ n }}<template v-if="!/[.…]$/.test(n)">.</template></p>
                    <template v-if="o.follow.length"><p>These change in the schema too:</p><ul><li v-for="f in o.follow.slice(0, 50)" :key="f.id + f.text">{{ f.at }}: {{ f.text }}</li><li v-if="o.follow.length > 50" class="muted">and {{ (o.follow.length - 50).toLocaleString('en') }} more</li></ul></template>
                    <template v-if="o.pieces.length"><p>In the original, with only this change:</p><div v-for="(h, n) in o.pieces" :key="n" class="lines"><p class="muted">{{ h.path }}, line {{ h.line }}</p><p v-for="(x, m) in h.old" :key="`o${m}`" class="old"><span class="hidden">Before: </span><span aria-hidden="true">− </span>{{ x }}</p><p v-for="(x, m) in h.now" :key="`n${m}`"><span class="hidden">Now: </span><span aria-hidden="true">+ </span>{{ x }}</p></div><p v-if="o.more" class="muted">and {{ o.more.toLocaleString('en') }} more places</p></template>
                    <p class="muted">The decision is written down beside the schema, and counts as long as this {{ c.id.startsWith('def_') ? 'definition' : 'field' }} stays as it is now.</p>
                  </template>
                  <button class="bordered" @click="apply(c, o)">Apply</button> <button class="bordered" @click="open = undefined; back()">Cancel</button>
                </section></template>
              </li><li v-if="g.rows.length > 200" class="muted">and {{ (g.rows.length - 200).toLocaleString('en') }} more</li></ul>
            </details>
          </template>
          <p v-if="older(link.companion)">This schema was imported with an earlier version of the application, and its original is still read as it was then. <button class="link" @click="session.openDoc('again', doc.path)">Read the original again</button> to write more kinds of changes into it.</p>
          <DecisionList :companion="link.companion" :path="doc.path" @back="back" />
          <p v-if="onlyUdm" class="muted">{{ onlyUdm.toLocaleString('en') }} {{ onlyUdm === 1 ? 'change is' : 'changes are' }} only in UDM, such as "sensitive". No other format has {{ onlyUdm === 1 ? 'it' : 'them' }}, so the file does not contain {{ onlyUdm === 1 ? 'it' : 'them' }}.</p>
        </template>
        <template v-else>
          <h2>Not connected with the original</h2>
          <p :class="{ warn: link.problem }">{{ link.problem?.replace(/\.$/, '') ?? 'It is not known where each field comes from, because the import did not write it down' }}.</p>
          <button class="bordered" @click="session.openDoc('connect', doc.path)">Connect with the original</button>
        </template>
      </section>
      <div class="foot">
        <button class="bordered" :disabled="Boolean(why)" :aria-describedby="why ? 'original-reason' : undefined" @click="saveOriginal">Save a copy</button>
        <span v-if="why" id="original-reason" class="muted">{{ why }}</span><span v-else class="muted">{{ originalTarget }}. The project does not change.</span>
      </div>
    </template>
    <template v-else-if="answer">
      <div class="area text">
        <pre v-if="text !== undefined" tabindex="0" role="region" aria-label="Exported schema">{{ shown.text }}</pre>
        <p v-else class="muted none">There is no result to show</p>
        <p v-if="shown.more" class="muted more">{{ shown.more.toLocaleString('en') }} more lines are not shown. The saved file is complete.</p>
      </div>
      <p v-if="originals.length" class="muted from">This report compares the file with UDM. What only the original says is at its end. <button class="link" @click="session.openDoc('compare', doc.path)">Compare with the original</button> shows what the import changed or lost.</p>
      <ConversionReport v-model:seen="seen" :conversion="answer" :linked="n => Boolean(n.udm)" @go="session.openDefinition(doc.path, $event.udm!.element ?? $event.udm!.definition)">
        <NotInFile v-if="originals.length && schema && text !== undefined" :doc="schema.doc" :origin="source" :said :format :start="start || undefined" :namespace @go="session.openDefinition(doc.path, $event)" @original="session.showLine" @connect="session.openDoc('connect', doc.path)" @again="session.openDoc('again', doc.path)" />
      </ConversionReport>
      <div class="foot">
        <button class="bordered" :disabled="Boolean(reason)" :aria-describedby="reason ? 'export-reason' : undefined" @click="save">Save a copy</button>
        <span v-if="reason" id="export-reason" class="muted">{{ reason }}</span><span v-else class="muted">{{ target }}. The project does not change.</span>
      </div>
    </template>
  </div>
</template>
<style scoped>
@import './convert.css';
@import './report.css';
@import './would.css';
.ways { display: flex; flex-wrap: wrap; gap: 4px 20px; border: 0; padding: 0; margin: 0; }
.ways label { display: inline-flex; align-items: center; gap: 6px; min-height: var(--control-height); }
.told { overflow: auto; flex: 0 1 auto; min-height: 80px; max-height: 45%; padding: 8px var(--edge); border-top: 1px solid var(--line); background: var(--panel); }
.warn, .unsupported { color: var(--warning); }
.conflict { color: var(--error); }
.options-of { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0; }
h2:focus:not(:focus-visible) { outline: none; }
.pieces { flex: 1; min-height: 0; overflow: auto; padding: 10px 14px; }
.pieces h2 { margin: 0 0 2px; font-size: var(--text-small); font-weight: 600; }
.pieces section { margin-bottom: 12px; }
.pieces .old, .pieces .now { margin: 0; font: var(--text-small)/1.5 var(--code); white-space: pre-wrap; overflow-wrap: anywhere; }
.pieces .old { color: var(--muted); }
.options { display: grid; gap: 6px; padding: 8px var(--edge); border-bottom: 1px solid var(--line); flex: none; }
.pair { display: flex; align-items: center; gap: 8px; }
.pair input { width: 320px; min-width: 0; }
.text { flex-direction: column; }
pre { flex: 1; min-height: 0; margin: 0; padding: 10px 14px; overflow: auto; font: var(--text-small)/1.5 var(--code); }
.none, .more { padding: var(--edge); }
.from { flex: none; margin: 0; padding: 8px var(--edge) 0; border-top: 1px solid var(--line); background: var(--panel); }
.from + * { border-top: 0; }
</style>
