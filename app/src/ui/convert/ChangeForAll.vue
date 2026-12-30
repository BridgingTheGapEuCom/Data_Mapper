<script setup lang="ts">
// Everything that a change for all uses would do, before it is done: in the original, in the schema, for mappings and
// integrations, and where nobody can know it. What the schema does not show has to be acknowledged by name.
import { computed, reactive, ref, useId, useTemplateRef, watch } from 'vue';
import type { Companion } from '../../domain/convert/companion';
import { resolved, undone, type Step } from '../../domain/convert/decide';
import type { Option, Row, UpdateAnswer, UpdateRequest } from '../../domain/convert/update';
import { findingText } from '../../domain/describe';
import { projectImpact, type Affected, type Effect } from '../../domain/impact';
import type { Consequence } from '../../domain/schemaUse';
import { SchemaModel } from '../../domain/schema';
import { operationsOf, useText } from '../../domain/convert/openapiPlaces';
import ApiUses from './ApiUses.vue';
import XsdImpact from './XsdImpact.vue';
import Icon from '../Icon.vue';
import { useSession } from '../session';
import { useWork } from './work';

const { path, companion, row, option, files, place } = defineProps<{ path: string; companion: Companion; row: Row; option: Option; /** The originals, as they are given out. */ files: UpdateRequest['files']; /** The path of an original in the project. */ place: (file: string) => string | undefined }>();
const emit = defineEmits<{ apply: [option: Option]; cancel: [] }>();
const session = useSession(), id = useId(), MANY = 200, first = useTemplateRef('first');
const schema = computed(() => session.project.value?.schemas.find(s => s.path === path));
// ---- a content that is written once for each of its types ----
const media = computed(() => option.impact!.media), picks = reactive<Record<string, 'for-all' | 'only-here' | undefined>>({}), work = useWork<UpdateAnswer>(first);
const undecided = computed(() => media.value?.others.some(o => !picks[o.about]) ?? false), offered = computed(() => media.value?.others.every(o => picks[o.about] === o.choice) ?? true);
/** Exactly what was chosen, tried and checked. Nothing while this is not known. */
const now = computed(() => undecided.value || offered.value ? option : work.busy.value ? undefined : work.answer.value?.rows.find(r => r.id === row.id)?.options?.find(o => o.impact));
const failed = computed(() => now.value || work.busy.value ? '' : work.problem.value || (work.answer.value?.rows.find(r => r.id === row.id)?.reasons.at(-1)?.text ?? 'It could not be tried'));
watch(picks, () => {
  const s = schema.value;
  if (undecided.value || offered.value || !s) { work.clear(); return; }
  work.start(() => session.platform.convert.updateOriginal({ doc: s.doc, companion, files, scope: { id: row.id, media: { ...picks } as Record<string, 'for-all' | 'only-here'> } }));
});
const types = computed(() => media.value && !undecided.value ? [media.value.of, ...media.value.others.filter(o => picks[o.about] === 'for-all')].map(o => o.media).join(', ') : '');
const impact = computed(() => (now.value ?? option).impact!);
const next = computed(() => schema.value && resolved(schema.value.doc, companion, row.id, (now.value ?? option) as Step)?.doc);
const effects = computed(() => { const s = schema.value; return s && next.value ? projectImpact(session.project.value!, path, { ids: [row.id, ...(now.value ?? option).follow.map(f => f.id), ...impact.value.stay.map(x => x.id)], next: next.value, before: undone(s.doc, companion, new Set([row.id])) }) : undefined; });
const names = computed(() => new Map([...new SchemaModel(schema.value!.doc).names(), ...next.value ? new SchemaModel(next.value).names() : []]));
const say = (x: Consequence) => findingText(x.finding, new Map([...x.mapping === undefined ? [] : session.namesOf({ id: '', kind: 'mapping', path: x.path, mapping: x.mapping }), ...names.value]));
const words: Record<string, string> = { error: 'Error', warning: 'Warning', accepted: 'Accepted', info: 'Note' };
const count = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
const parts = computed(() => [{ id: row.id, at: row.at, text: row.text }, ...(now.value ?? option).follow]);
const who = computed(() => effects.value ? [...effects.value.mappings, ...effects.value.integrations] : []);
const some = (all: string[]) => all.slice(0, 5).join(', ') + (all.length > 5 ? ` and ${(all.length - 5).toLocaleString('en')} more` : '');
const how = (a: Affected) => (list => list + (a.with ? `, and has the mapping ${some(a.with)}` : ''))(what(a));
const what = (a: Affected) => { const list = some(a.at); return a.how === 'reuses' ? `${a.user.mapping === undefined ? 'has the mapping' : 'reuses the mapping'} ${list}` : a.how === 'inside' ? `${a.user.mapping === undefined ? 'describes a message with' : 'uses'} ${list}, which ${a.at.length === 1 ? 'has' : 'have'} it inside` : list; };
/** Never "still valid": the checker sees types and structure, and not what is meant. */
const state = (a: Affected) => a.worse ? count(a.worse, 'new problem') : a.notes ? `${count(a.notes, 'new note')}. If it still fits is not certain` : 'nothing new from the checker. If it still fits is not certain';
const worse = computed(() => effects.value?.added.filter(x => x.finding.severity === 'error' || x.finding.severity === 'warning') ?? []);
const usages = computed(() => impact.value.usages), WHY = { apart: 'was not imported', alternative: 'an alternative that was not taken over', condition: 'only a condition', text: 'a part of a text, which the schema does not show' };
const lines = (file: string, line?: number) => line === undefined ? file : `${file}, line ${line}`;

// ---- what has to be seen ----
const seen = ref(false), sure = ref(false), agreed = ref(false), known = ref(false), ruled = ref(false);
const api = computed(() => impact.value.api), reaches = computed(() => api.value ? operationsOf(api.value.uses) : 0), asks = computed(() => reaches.value > 0 || Boolean(api.value?.unsure.length));
/** What can go wrong, for the kinds of messages that use it. Never that nothing can. */
const certain = computed(() => { const inResponse = (u: { part: string }) => u.part.startsWith('response'), a = api.value; return !a ? [] : [...a.uses.some(u => !inResponse(u)) ? a.callers.request.map(x => `In a request: ${x}`) : [], ...a.uses.some(inResponse) ? a.callers.response.map(x => `In a response: ${x}`) : []]; });
/** Without another part of the schema, this is only about the API. */
const only = computed(() => row.state === 'confirm' && !impact.value.xsd);
const xsd = computed(() => impact.value.xsd ?? []), rules = computed(() => new Set(xsd.value.flatMap(x => x.rules.map(r => `${r.file} ${r.line}`))).size);
// What was confirmed was this list. With another one, both are asked again.
watch(() => JSON.stringify([picks, impact.value, parts.value, worse.value.map(say)]), () => { seen.value = sure.value = agreed.value = known.value = ruled.value = false; });
const reason = computed(() => undecided.value ? 'Decide about each type of the content first' : work.busy.value ? 'Not ready yet' : !now.value ? 'This choice is not possible' : !effects.value ? 'It is not certain what would change' : effects.value.lost.length ? 'Parts of the schema would lose their identity' : asks.value && !agreed.value ? 'Confirm the change of the API first' : xsd.value.length && !known.value ? 'Confirm the change of the shared part first' : rules.value && !ruled.value ? 'Confirm the rules that compare values first' : usages.value.length && !seen.value ? `Confirm the ${usages.value.length === 1 ? 'use' : 'uses'} that this schema does not show first` : worse.value.length && !sure.value ? 'Confirm what the checker says first' : '');
function apply() { if (!reason.value && now.value) emit('apply', now.value); }
const show = (file: string, line?: number) => { const at = place(file); if (at !== undefined) session.showLine(at, line); };
const mark = (x: Effect) => x.yours ? ' (already there, since your change)' : '';
</script>
<template>
  <section class="would" :aria-label="only ? 'What this means: change of the API' : 'What this means: change for all uses'">
    <p>{{ only ? 'This part of the original describes messages of an API.' : 'One part of the original is used in several places. This changes it for all of them.' }} Nothing happens before you choose "Apply".</p>
    <section v-if="media" :aria-labelledby="`${id}-media`">
      <h3 :id="`${id}-media`">Types of this content in the original: {{ media.others.length + 1 }}</h3>
      <p>The original describes the same content once for each type. This schema shows {{ media.of.media }} (<button class="link" @click="show(media.of.file, media.of.line)">{{ lines(media.of.file, media.of.line) }}</button>), so this one always changes. Decide about each other one:</p>
      <fieldset v-for="(o, n) in media.others" :key="o.about" class="type"><legend>{{ o.media }}</legend>
        <p><button class="link" @click="show(o.file, o.line)">{{ lines(o.file, o.line) }}</button>: {{ o.uses.slice(0, 5).map(u => useText({ ...u, media: undefined })).join('; ') || 'no operation uses it' }}{{ o.uses.length > 5 ? ` and ${(o.uses.length - 5).toLocaleString('en')} more` : '' }}</p>
        <label><input :ref="n ? undefined : 'first'" v-model="picks[o.about]" type="radio" :name="`${id}-${n}`" value="for-all" /> Changes too</label>
        <label><input v-model="picks[o.about]" type="radio" :name="`${id}-${n}`" value="only-here" /> Stays as it is</label>
      </fieldset>
      <p role="status"><span v-if="work.busy.value" class="muted">Trying this choice…</span><span v-else-if="failed" class="error">This choice is not possible: {{ failed }}</span></p>
    </section>
    <section :aria-labelledby="`${id}-source`">
      <h3 :id="`${id}-source`">In the original</h3>
      <p>{{ only ? 'The part' : 'The shared part' }}: <template v-for="(s, i) in impact.source" :key="i">{{ i ? '; ' : '' }}<button class="link" @click="show(s.file, s.line)">{{ lines(s.file, s.line) }}</button></template></p>
      <p v-if="impact.owner">{{ impact.owner.kind === 'operation' ? 'It belongs to this operation only.' : impact.owner.kind === 'address' ? `It belongs to the address "${impact.owner.name}", so every operation there has it.` : `It belongs to the ${impact.owner.kind === 'part' ? 'shared part' : 'schema'} "${impact.owner.name}". Everything that refers to it gets the change.${reaches > 1 ? ' To change it for one operation only, that operation would need a content of its own in the original.' : ''}` }}</p>
      <p v-if="undecided" class="muted">Which lines change is shown when you have decided about each type of the content.</p>
      <template v-else-if="now"><div v-for="(h, n) in now.pieces" :key="n" class="lines" tabindex="0" role="group" :aria-label="`${h.path}, line ${h.line}`"><p class="muted">{{ h.path }}, line {{ h.line }}</p><p v-for="(x, m) in h.old" :key="`o${m}`" class="old"><span class="hidden">Before: </span><span aria-hidden="true">− </span>{{ x }}</p><p v-for="(x, m) in h.now" :key="`n${m}`"><span class="hidden">Now: </span><span aria-hidden="true">+ </span>{{ x }}</p></div>
      <p v-if="now.more" class="muted">and {{ now.more.toLocaleString('en') }} more places</p>
      <p v-if="files.length > 1">{{ count(now.files.length, 'file changes', 'files change') }}: {{ now.files.join(', ') }}.{{ files.length > now.files.length ? ' All others stay as they are, byte for byte.' : '' }}</p>
      <p v-for="n in now.notes" :key="n" class="muted">{{ n }}<template v-if="!/[.…]$/.test(n)">.</template></p></template>
    </section>
    <section :aria-labelledby="`${id}-schema`">
      <h3 :id="`${id}-schema`">Changes in this schema: {{ parts.length.toLocaleString('en') }}</h3>
      <details :open="parts.length <= 20 || undefined"><summary><Icon name="chevron" />{{ count(parts.length, 'field or definition', 'fields and definitions') }}</summary>
        <ul><li v-for="f in parts.slice(0, MANY)" :key="f.id + f.text"><button class="link" @click="session.openDefinition(path, f.id)">{{ f.at }}</button>: {{ f.text }}{{ ' ' }}<span v-if="f.id === row.id" class="muted">(your change)</span></li><li v-if="parts.length > MANY" class="muted">and {{ (parts.length - MANY).toLocaleString('en') }} more</li></ul>
      </details>
      <details v-if="impact.stay.length" :open="impact.stay.length <= 20 || undefined"><summary><Icon name="chevron" />{{ count(impact.stay.length, 'other part comes', 'other parts come') }} from there too, and nothing changes for {{ impact.stay.length === 1 ? 'it' : 'them' }} in the schema</summary>
        <ul><li v-for="x in impact.stay.slice(0, MANY)" :key="x.id"><button class="link" @click="session.openDefinition(path, x.id)">{{ x.at }}</button></li><li v-if="impact.stay.length > MANY" class="muted">and {{ (impact.stay.length - MANY).toLocaleString('en') }} more</li></ul>
      </details>
      <details v-if="effects?.holders.length"><summary><Icon name="chevron" />{{ count(effects.holders.length, 'part has', 'parts have') }} one of these inside</summary>
        <ul><li v-for="x in effects.holders.slice(0, MANY)" :key="x">{{ x }}</li><li v-if="effects.holders.length > MANY" class="muted">and {{ (effects.holders.length - MANY).toLocaleString('en') }} more</li></ul>
      </details>
    </section>
    <section v-if="effects" :aria-labelledby="`${id}-project`">
      <h3 :id="`${id}-project`">Mappings and integrations: {{ who.length.toLocaleString('en') }}</h3>
      <p v-if="!who.length">No mapping or integration that could be read uses these parts.</p>
      <template v-else>
        <p v-if="effects.lost.length" class="error">These parts would get another identity, so references to them would lead nowhere: {{ effects.lost.slice(0, 20).join(', ') }}.</p>
        <p v-else>None of them is changed. All IDs stay, so their references still lead to the same parts. That does not say that they still fit.</p>
        <details :open="who.length <= 20 || undefined"><summary><Icon name="chevron" />{{ count(effects.mappings.length, 'mapping') }}, {{ count(effects.integrations.length, 'integration') }}</summary>
          <ul aria-label="Affected mappings and integrations"><li v-for="a in who.slice(0, MANY)" :key="`${a.user.path} ${a.user.mapping}`"><button class="link" @click="session.showUser(a.user)">{{ a.user.name }}</button> <span class="muted">{{ a.user.mapping === undefined ? 'integration' : 'mapping' }}</span> {{ how(a) }}: <strong v-if="a.worse" class="warning">{{ state(a) }}</strong><template v-else>{{ state(a) }}</template></li><li v-if="who.length > MANY" class="muted">and {{ (who.length - MANY).toLocaleString('en') }} more</li></ul>
        </details>
      </template>
      <template v-if="effects.added.length"><p>New from the checker, compared with the schema without your change:</p>
        <ul aria-label="New findings"><li v-for="(x, i) in effects.added.slice(0, MANY)" :key="i"><strong :class="x.finding.severity">{{ words[x.finding.severity] }}</strong> <span class="muted">{{ x.name }}</span> {{ say(x) }}<span class="muted">{{ mark(x) }}</span></li><li v-if="effects.added.length > MANY" class="muted">and {{ (effects.added.length - MANY).toLocaleString('en') }} more</li></ul></template>
      <p v-else>The checker finds nothing new in the schema{{ who.length ? ' and in what uses it' : '' }}.</p>
      <details v-if="effects.gone.length"><summary><Icon name="chevron" />{{ count(effects.gone.length, 'finding is', 'findings are') }} gone</summary><ul><li v-for="(x, i) in effects.gone.slice(0, MANY)" :key="i">{{ words[x.finding.severity] }} <span class="muted">{{ x.name }}</span> {{ say(x) }}</li></ul></details>
      <label v-if="worse.length" class="sure"><input v-model="sure" type="checkbox" :disabled="undecided || !now" /> I have seen what the checker says: {{ count(worse.length, 'new problem') }}</label>
      <p class="muted">Only the project that is open was looked at. Mappings and integrations in other folders are not known.</p>
      <template v-if="effects.unsure.length"><p class="warning">Not known:</p><ul aria-label="Not known"><li v-for="x in effects.unsure" :key="x">{{ x }}.</li></ul></template>
    </section>
    <section v-if="api" :aria-labelledby="`${id}-api`">
      <h3 :id="`${id}-api`">Operations of the API that use it: {{ reaches.toLocaleString('en') }}</h3>
      <p v-if="!api.uses.length">No operation in the files uses it.</p>
      <template v-else>
        <ApiUses :uses="api.uses" :place="place" @show="show" />
        <p>References: all of them still lead to their schemas. That says nothing about the callers.</p>
        <p>Callers: whether they still work with the API is not known.{{ certain.length ? ' What can go wrong:' : '' }}</p>
        <ul v-if="certain.length" aria-label="What can go wrong for callers"><li v-for="x in certain" :key="x">{{ x }}.</li></ul>
      </template>
      <template v-if="api.unsure.length"><p class="warning">The list may not be complete:</p><ul aria-label="What may be missing in the list"><li v-for="x in api.unsure" :key="x">{{ x }}.</li></ul></template>
      <label v-if="asks" class="sure"><input v-model="agreed" type="checkbox" :disabled="undecided || !now" /> I have seen that this changes the API{{ reaches ? ` for ${count(reaches, 'operation')}` : '' }}{{ types ? `, for ${types}` : '' }}{{ api.unsure.length ? ', and that there can be more' : '' }}</label>
    </section>
    <section v-if="xsd.length" :aria-labelledby="`${id}-xsd`">
      <h3 :id="`${id}-xsd`">What gets the change in the original</h3>
      <XsdImpact v-for="(x, i) in xsd" :key="i" :reach="x" :several="files.length > 1" @show="show" />
      <p>Not known: other files that use this original, messages that name a type with "xsi:type", and programs that read or write these messages. If they still fit is not certain.</p>
      <label class="sure"><input v-model="known" type="checkbox" :disabled="!now" /> I have seen what gets this change in the original, and that there can be more</label>
      <label v-if="rules" class="sure"><input v-model="ruled" type="checkbox" :disabled="!now" /> I have seen what this means for {{ count(rules, 'rule that compares values', 'rules that compare values') }}</label>
    </section>
    <section v-if="usages.length" :aria-labelledby="`${id}-usages`">
      <h3 :id="`${id}-usages`">Used in the original, but not in this schema: {{ usages.length.toLocaleString('en') }}</h3>
      <p>The change holds for {{ usages.length === 1 ? 'this' : 'these' }} too. What it means there cannot be seen in the schema.</p>
      <ul class="all" tabindex="0" :aria-labelledby="`${id}-usages`"><li v-for="u in usages" :key="`${u.file}#${u.pointer}`"><strong>{{ u.name }}</strong>, <button class="link" @click="show(u.file, u.line)">{{ lines(u.file, u.line) }}</button><span class="muted">: {{ WHY[u.why] }}{{ u.over ? `, uses it over ${u.over}` : '' }}</span></li></ul>
      <label class="sure"><input v-model="seen" type="checkbox" :disabled="undecided || !now" /> I have seen that {{ usages.length === 1 ? 'this use changes' : `these ${usages.length.toLocaleString('en')} uses change` }} too</label>
    </section>
    <p class="muted">The decision is written down beside the schema, and counts as long as this {{ row.id.startsWith('def_') ? 'definition' : 'field' }} stays as it is now. Undo takes all of it back in one step.</p>
    <div class="buttons"><button class="bordered" :disabled="Boolean(reason)" :aria-describedby="reason ? `${id}-reason` : undefined" @click="apply">Apply</button> <button class="bordered" @click="emit('cancel')">Cancel</button> <span v-if="reason" :id="`${id}-reason`" class="muted">{{ reason }}</span></div>
  </section>
</template>
<style scoped>
@import './report.css';
@import './would.css';
h3 { font-size: inherit; margin: 6px 0 2px; }
.warning { color: var(--warning); }
.error { color: var(--error); }
.all { max-height: 240px; overflow: auto; margin: 0; }
.type { border: 1px solid var(--line); margin: 4px 0; padding: 4px 8px; }
.type legend { font-weight: 600; padding: 0 4px; }
.type label { display: inline-flex; align-items: center; gap: 6px; min-height: var(--control-height); margin-right: 16px; }
.sure { display: flex; align-items: center; gap: 6px; min-height: var(--control-height); }
.buttons { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
</style>
