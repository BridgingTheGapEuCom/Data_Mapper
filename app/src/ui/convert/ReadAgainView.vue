<script setup lang="ts">
// The original of an older import is read again, in the way of today. What the schema would get is shown first, with
// what stays, what has to be decided, and what it means for mappings. Nothing changes before "Apply", and then all at once.
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { rereadSchema, usedIds } from '../../domain/create';
import { findingText } from '../../domain/describe';
import { optionText } from '../../domain/convert/decide';
import { older, reconcile, type Ask, type Choice, type Choices, type RereadAnswer } from '../../domain/convert/reread';
import { toConfirm } from '../../domain/convert/report';
import { sha256 } from '../../domain/convert/sha256';
import { withFiles } from '../../domain/edit';
import { folderOf } from '../../domain/project';
import { SchemaModel } from '../../domain/schema';
import { consequences, schemaUsers, usedIn } from '../../domain/schemaUse';
import Icon from '../Icon.vue';
import { useSession, type Doc } from '../session';
import ConversionReport from './ConversionReport.vue';
import { bytesOf, useOriginal } from './original';
import { useWork } from './work';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), first = useTemplateRef('first');
const schema = computed(() => session.project.value?.schemas.find(s => s.path === doc.path)), away = computed(() => session.active.value?.id !== doc.id);
const link = useOriginal(session, () => away.value ? undefined : doc.path), companion = computed(() => link.value.state === 'connected' ? link.value.companion : undefined);
const work = useWork<RereadAnswer>(first), { answer, busy, problem } = work;
const picked = shallowRef<Record<string, number>>(), choices = shallowRef<Choices>({}), seen = ref(false), sure = ref(false), refused = ref('');
onMounted(() => first.value?.focus());
/** The files with their places relative to each other, as the export has them. */
const files = computed(() => {
  if (link.value.state !== 'connected') return [];
  const all = link.value.files.map(f => ({ ...f, way: folderOf(f.path).split('/') })), same = all.map(f => f.way).reduce((a, b) => { const n = a.findIndex((s, i) => s !== b[i]); return n < 0 ? a : a.slice(0, n); });
  return all.map(f => ({ path: f.path.split('/').slice(same.length).join('/'), bytes: f.bytes }));
});
function run() {
  const s = schema.value, c = companion.value;
  refused.value = '';
  if (s && c && older(c)) work.start(() => session.platform.convert.readAgain({ doc: s.doc, companion: c, files: files.value, used: [...usedIds(session.project.value!)], ...picked.value && { picked: picked.value } })); else if (link.value.state !== 'reading') work.clear();
}
// The schema can be changed in its own tab while this one is open. Then everything is compared again.
let made = '';
watch([() => session.project.value?.files.get(doc.path)?.text, files, picked, away], () => {
  if (away.value || link.value.state === 'reading') return;
  const now = JSON.stringify([session.project.value?.files.get(doc.path)?.text, companion.value?.files, picked.value]);
  if (now === made && answer.value) return;
  made = now;
  run();
}, { immediate: true });
function pick(key: string, value: string) { const { [key]: _, ...rest } = picked.value ?? companion.value?.import.picked ?? {}; picked.value = value === '' ? rest : { ...rest, [key]: Number(value) }; }

const used = computed(() => usedIn(session.project.value!, doc.path));
const result = computed(() => { const s = schema.value, c = companion.value, a = answer.value; return s && c && older(c) && a?.before && a.next && a.import && !a.problem && !busy.value ? reconcile(s.doc, c, { before: a.before, next: a.next, import: a.import }, used.value, choices.value) : undefined; });
function choose(a: Ask, choice: Choice) { choices.value = { ...choices.value, [a.key]: { choice, for: a.for } }; }
const WHY: Record<Ask['why'], string> = { both: 'You changed it, and the new reading is different too', used: 'Mappings or integrations use it, and its structure would change', gone: '', removed: '', same: '', rule: '' };

// ---- what is different ----
const MANY = 200, TOPICS: [RegExp, string][] = [
  [/^(the rule for|what must not be there|oneOf|anyOf)/, 'Rules between fields'], [/^(was |is called|choice|its kinds|twice|entries|no entry|an entry)/, 'Types'], [/(description|examples|deprecated|only for (requests|responses))/, 'Descriptions, examples and remarks'], [/^(is required|is optional|can be null|cannot be null)/, 'Required, and null'], [/./, 'Limits and formats'],
];
const news = computed(() => {
  const r = result.value, all = new Map<string, { id: string; at: string; text: string }[]>(), add = (topic: string, x: { id: string; at: string; text: string }) => all.set(topic, [...all.get(topic) ?? [], x]);
  if (!r) return [];
  for (const t of r.difference.added) add({ field: 'Fields', definition: 'Definitions', entries: 'Dynamic entries', option: 'Kinds of a value' }[t.kind], { id: t.id, at: t.at, text: '' });
  for (const t of r.difference.different) for (const [topic, parts] of Map.groupBy(t.text.split('; '), p => TOPICS.find(([is]) => is.test(p))![1])) add(topic, { id: t.id, at: t.at, text: parts.join('; ') });
  return [...all].map(([title, list]) => ({ title, list }));
});
const groups = computed(() => {
  const r = result.value;
  if (!r) return [];
  const own = (all: typeof r.kept) => all.map(c => ({ id: c.id, at: c.at, text: c.text + (c.before ? `. Before: ${c.before}` : '') + (c.own ? ' (only in UDM)' : '') }));
  return [
    ...news.value.map(g => ({ ...g, title: `New reading: ${g.title.toLowerCase()}`, about: '', warn: false })),
    { title: 'Removed', about: 'as you decided, or because something else has taken their place', warn: true, list: [...[...r.difference.gone, ...r.difference.unclear].map(t => ({ id: t.id, at: t.at, text: '' })), ...r.unnamed.map(d => ({ id: d.id, at: d.at, text: 'the definition without a name that was made for it' }))] },
    { title: 'Your changes that stay', about: 'they are still changes since the import', warn: false, list: own(r.kept) },
    { title: 'Changes only from now on', about: 'the new reading says something else than the schema, so "Updated original" would write them', warn: true, list: own(r.fresh) },
    { title: 'No changes any more', about: 'the schema and the original say the same now', warn: false, list: own(r.settled) },
    { title: 'Connected with the original', about: 'you made them by hand, and now it is known where they come from', warn: false, list: r.twins.map(t => ({ id: t.id, at: t.at, text: '' })) },
    { title: 'Still there, because something refers to them', about: '', warn: true, list: r.stay.map(at => ({ id: at, at, text: '' })) },
    { title: 'Decisions about the original', about: '', warn: r.decisions.some(d => d.state === 'ends'), list: r.decisions.map((d, i) => ({ id: String(i), at: d.at, text: `${optionText(d.decision)}. ${{ stays: 'It stays', ends: 'It does not count any more', ended: 'It did not count' }[d.state]}: ${d.text}` })) },
    { title: 'New in the report', about: 'the old reading did not say it', warn: r.notes.added.some(n => n.significant), list: r.notes.added.map((n, i) => ({ id: String(i), at: n.at, text: `${n.outcome}. ${n.text}` })) },
    { title: 'Not in the report any more', about: '', warn: false, list: r.notes.gone.map((n, i) => ({ id: String(i), at: n.at, text: `${n.outcome}. ${n.text}` })) },
  ].filter(g => g.list.length);
});
const gained = computed(() => news.value.reduce((n, g) => n + g.list.length, 0));
const count = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
const summary = computed(() => { const r = result.value; return !r ? '' : [gained.value ? count(gained.value, 'new fact') : 'Nothing new', ...r.asks.length ? [`${r.asks.length - r.open} of ${count(r.asks.length, 'question')} answered`] : [], ...r.kept.length ? [`${count(r.kept.length, 'change')} of yours ${r.kept.length === 1 ? 'stays' : 'stay'}`] : []].join(' · '); });

// ---- the step, and what it means for everything that uses the schema ----
const step = computed(() => result.value && !result.value.problem ? rereadSchema(session.project.value!, doc.path, result.value) : undefined);
const effects = computed(() => {
  const c = step.value, p = session.project.value!;
  if (!c || 'refused' in c) return undefined;
  const next = withFiles(p, new Map([...c.edit.also ?? [], c.edit].map(f => [f.path, f.text]))), all = consequences(p, next, doc.path), names = new Map([...new SchemaModel(schema.value!.doc).names(), ...new SchemaModel(result.value!.doc).names()]);
  const say = (list: typeof all.added) => list.map(x => ({ ...x, text: findingText(x.finding, new Map([...x.mapping === undefined ? [] : session.namesOf({ id: '', kind: 'mapping', path: x.path, mapping: x.mapping }), ...names])) }));
  return { added: say(all.added), gone: say(all.gone) };
});
const worse = computed(() => effects.value?.added.filter(x => x.finding.severity === 'error' || x.finding.severity === 'warning') ?? []);
watch(() => worse.value.map(x => x.text).join('\n'), () => { sure.value = false; });
const words: Record<string, string> = { error: 'Error', warning: 'Warning', accepted: 'Accepted', info: 'Note' };
const others = computed(() => new Set([...used.value.values()].flat().map(u => `${u.path} ${u.mapping}`)).size);
/** Only what is new has to be confirmed. The rest was, at the import. */
const heavy = computed(() => { const r = result.value; return r ? toConfirm({ preserved: 0, notes: r.notes.added }, true).length : 0; });
const reason = computed(() => {
  const r = result.value;
  return !r ? 'Not ready yet' : r.problem ? 'It cannot be applied' : r.open ? `Answer ${count(r.open, 'question')} first` : heavy.value && !seen.value ? 'Confirm the differences in the report first' : worse.value.length && !sure.value ? 'Confirm what the checker says first' : '';
});
async function apply() {
  const c = step.value, now = companion.value;
  if (reason.value || !c || !now || link.value.state !== 'connected') return;
  refused.value = 'refused' in c ? c.refused : '';
  if ('refused' in c) return;
  // Something else can have changed an original while this was open.
  for (const [i, f] of link.value.files.entries()) {
    const bytes = await bytesOf(session, f.path).catch(() => undefined);
    if (!bytes || sha256(bytes) !== now.files[i].sha256) { refused.value = `${f.path} is not the original any more that was read here. Nothing was changed. Reload the project.`; return; }
  }
  if (step.value !== c) return;
  session.openDoc('schema', doc.path);
  if (await session.applyFile(session.active.value!, c.edit)) { session.told.value = 'The original was read again, and the schema was changed'; session.closeDoc(doc.id); await nextTick(); document.getElementById(`tab-${session.docs.active}`)?.focus(); }
}
</script>
<template>
  <div class="convert">
    <div class="bar"><h1 class="cut">{{ session.titleOf(doc) }}</h1><span class="muted">Schema {{ schema?.doc.version }}</span></div>
    <section class="about" aria-label="Reading">
      <p>This schema was imported with an earlier version of the application. The same original is read again, and more of it can be understood now. Nothing changes before you choose "Apply".</p>
      <div class="line"><button ref="first" class="bordered" @click="run">Read again</button><span v-if="busy || link.state === 'reading'" class="muted" role="status">Reading…</span><button v-if="busy" class="bordered" @click="work.cancel()">Stop</button></div>
      <p v-if="problem" class="wrong" role="alert">{{ problem }}</p>
      <template v-if="link.state === 'apart'"><p class="wrong" role="alert">{{ link.problem?.replace(/\.$/, '') ?? 'It is not known where each field comes from' }}. So the original cannot be read again.</p><button class="bordered" @click="session.openDoc('connect', doc.path)">Connect with the original</button></template>
      <p v-else-if="companion && !older(companion)">The original was read in the newest way already.</p>
      <p v-if="answer?.problem && !busy" class="wrong" role="alert">{{ answer.problem.replace(/\.$/, '') }}.</p>
    </section>
    <template v-if="answer && !busy">
      <div class="told">
        <section v-if="result" class="changes" aria-label="What would change">
          <h2>{{ summary }}</h2>
          <p v-if="result.problem" class="wrong" role="alert">{{ result.problem }}.</p>
          <p>{{ count(result.ids.same, 'ID stays', 'IDs stay') }} as {{ result.ids.same === 1 ? 'it is' : 'they are' }}, {{ result.ids.added.toLocaleString('en') }} {{ result.ids.added === 1 ? 'is' : 'are' }} new, and {{ result.ids.gone.toLocaleString('en') }} {{ result.ids.gone === 1 ? 'goes' : 'go' }} away.</p>
          <section v-if="result.asks.length" aria-label="To decide">
            <h3>To decide: {{ result.asks.length.toLocaleString('en') }}</h3>
            <fieldset v-for="(a, i) in result.asks" :key="a.key" class="ask">
              <legend><strong>{{ a.at }}</strong>: {{ a.text }}</legend>
              <p v-if="WHY[a.why]" class="muted">{{ WHY[a.why] }}.</p>
              <label><input type="radio" :name="`ask-${doc.id}-${i}`" :checked="a.chosen === 'mine'" @change="choose(a, 'mine')" /> <span>{{ a.why === 'both' || a.why === 'used' ? `Keep what the schema says: ${a.mine}` : a.mine }}</span></label>
              <label><input type="radio" :name="`ask-${doc.id}-${i}`" :checked="a.chosen === 'next'" @change="choose(a, 'next')" /> <span>{{ a.why === 'both' || a.why === 'used' ? `Take the new reading: ${a.next}` : a.next }}</span></label>
              <ul v-if="used.has(a.id)" :aria-label="`What uses ${a.at}`"><li v-for="(u, k) in schemaUsers(session.project.value!, doc.path, a.id).slice(0, 10)" :key="k"><button class="link" @click="session.showUser(u)">{{ u.name }}</button> {{ u.text }}</li></ul>
            </fieldset>
          </section>
          <section aria-label="Mappings and integrations">
            <h3>Mappings and integrations</h3>
            <p v-if="!others">Nothing uses this schema.</p>
            <p v-else>No mapping is changed. They stay with version {{ schema?.doc.version }} of this schema, which is this file.</p>
            <template v-if="effects">
              <p v-if="!effects.added.length && !effects.gone.length">The checker says the same as before about the schema{{ others ? ' and everything that uses it' : '' }}.</p>
              <ul v-if="effects.added.length" aria-label="New findings"><li v-for="(x, i) in effects.added.slice(0, MANY)" :key="i"><strong :class="x.finding.severity">{{ words[x.finding.severity] }}</strong> <span class="muted">{{ x.name }}</span> {{ x.text }}</li><li v-if="effects.added.length > MANY" class="muted">and {{ (effects.added.length - MANY).toLocaleString('en') }} more</li></ul>
              <details v-if="effects.gone.length"><summary><Icon name="chevron" />{{ count(effects.gone.length, 'finding is', 'findings are') }} gone</summary><ul><li v-for="(x, i) in effects.gone.slice(0, MANY)" :key="i">{{ words[x.finding.severity] }} <span class="muted">{{ x.name }}</span> {{ x.text }}</li></ul></details>
              <label v-if="worse.length" class="sure"><input v-model="sure" type="checkbox" /> I have seen what the checker says: {{ count(worse.length, 'new problem') }}</label>
            </template>
          </section>
          <p v-if="result.open">{{ result.open === 1 ? 'One question is' : `${result.open.toLocaleString('en')} questions are` }} still open. Until {{ result.open === 1 ? 'it is' : 'they are' }} answered, the lists below show {{ result.open === 1 ? 'that place' : 'those places' }} as the schema has {{ result.open === 1 ? 'it' : 'them' }} now. This is not an answer.</p>
          <details v-for="g in groups" :key="g.title" :open="g.list.length <= 20 || undefined">
            <summary><Icon name="chevron" /><strong :class="{ warn: g.warn }">{{ g.title }}: {{ g.list.length.toLocaleString('en') }}</strong><span class="muted">{{ g.about }}</span></summary>
            <ul><li v-for="x in g.list.slice(0, MANY)" :key="x.id + x.text">{{ x.at }}<template v-if="x.text">: {{ x.text }}</template><span v-if="used.get(x.id)" class="muted"> (used by {{ used.get(x.id)!.length }})</span></li><li v-if="g.list.length > MANY" class="muted">and {{ (g.list.length - MANY).toLocaleString('en') }} more</li></ul>
          </details>
        </section>
        <ConversionReport v-model:seen="seen" :conversion="{ preserved: answer.preserved, notes: answer.notes }" :linked="() => false" :known="!heavy" kept @pick="pick" />
      </div>
      <form class="foot" @submit.prevent="apply">
        <button class="bordered" type="submit" :disabled="Boolean(reason)" :aria-describedby="reason ? 'again-reason' : undefined">Apply</button>
        <button class="bordered" type="button" @click="session.closeDoc(doc.id)">Cancel</button>
        <span v-if="reason" id="again-reason" class="muted">{{ reason }}</span>
        <p v-if="refused" class="wrong" role="alert">{{ refused }}</p>
        <p class="muted note">Everything is one step, and undo takes all of it back. The original is not changed. The links go into a new file, and the old one stays in the folder, so the schema always has the links that belong to it, also if saving is interrupted.</p>
      </form>
    </template>
  </div>
</template>
<style scoped>
@import './convert.css';
@import './report.css';
.about { display: grid; gap: 6px; justify-items: start; padding: 8px var(--edge); border-bottom: 1px solid var(--line); flex: none; }
.told { flex: 1; min-height: 120px; overflow: auto; background: var(--panel); }
.told :deep(.report) { overflow: visible; }
.changes { padding: 8px var(--edge); }
.changes section { margin: 8px 0; }
.changes h3 { font-size: inherit; margin: 6px 0; }
.ask { border: 1px solid var(--line); border-radius: var(--radius); padding: 6px 10px; margin: 6px 0; }
.ask legend { padding: 0 4px; overflow-wrap: anywhere; }
.ask label { display: flex; align-items: baseline; gap: 6px; padding: 4px 0; overflow-wrap: anywhere; }
.warn, .warning { color: var(--warning); }
.error { color: var(--error); }
.sure { display: inline-flex; align-items: center; gap: 6px; min-height: var(--control-height); }
.note { flex-basis: 100%; font-size: var(--text-small); }
</style>
