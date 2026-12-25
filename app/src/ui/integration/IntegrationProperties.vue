<script setup lang="ts">
// What the selected system, interface, message, part or call says. A contract belongs to its system, so a change to it
// applies to every call that uses it.
import { computed, useTemplateRef } from 'vue';
import type { Finding } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import type { Change } from '../../domain/change';
import { callKey, findingsOf, type Entity, type Of } from '../../domain/integration';
import { messageKinds, METHODS, partKinds, PROTOCOLS, type IntegrationEditor, type InterfaceKey } from '../../domain/integrationEdit';
import type { Schemas } from '../../domain/project';
import { calledBy, callTitle, family, messageLabel, partLabel, statusLabel, type Section as Messages } from '../../domain/workspace';
import Icon from '../Icon.vue';
import PropertiesFrame from '../properties/PropertiesFrame.vue';
import PropertyInput, { type Input } from '../properties/PropertyInput.vue';
import { callerOptions, interfaceOptions, schemaOptions, schemaValue } from './options';

const { editor, selected, findings, names, path, schemas, sections, change } = defineProps<{
  editor: IntegrationEditor; selected?: string; findings: Finding[]; names: Map<string, string>; path: string; schemas: Schemas;
  /** The messages of the selected call, and how its parts are filled. */
  sections: Messages[];
  /** Makes a change; returns what is wrong, if it cannot be made. */
  change: (c: Change) => Promise<string | undefined>;
}>();
const emit = defineEmits<{ show: [key: string]; add: [c: Change]; interface: []; call: [from: { caller?: string; face?: string }]; schema: [path: string, definition?: string]; schemas: []; remove: []; details: []; close: [] }>();

/** Leads to another entity, or does something else. */
interface Link { key: string; text: string; note?: string; run?: () => void }
interface Line { label: string; text?: string; links?: Link[]; quiet?: boolean; input?: Input }
interface Action { label: string; title: string; run: () => void }
interface Part { title: string; note?: string; lines?: Line[]; links?: Link[]; none?: string; actions?: Action[] }

const model = computed(() => editor.model), item = computed(() => model.value.entity(selected));
const others = (o: object, known: string[]): Line[] => Object.entries(o).filter(([k]) => !known.includes(k)).map(([k, v]) => ({ label: `"${k}"`, text: JSON.stringify(v) }));
const text = (label: string, value: unknown, set: (v: string) => Change, more: Partial<Input> = {}): Line => ({ label, input: { value: value === undefined ? '' : String(value), commit: v => change(set(v)), ...more } });
const add = (label: string, title: string, make: () => Change): Action => ({ label, title, run: () => emit('add', make()) });
const callLink = (c: Parameters<typeof calledBy>[0], note = true): Link => ({ key: callKey(c.id), text: callTitle(c), note: note ? calledBy(c) : c.systemName });

const lower = (s: string) => /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
const parts = computed((): Part[] => {
  const e = item.value;
  if (!e) {
    const d = model.value.doc;
    return [{ title: 'Integration', lines: [
      text('Name', d.name, v => editor.setDocument('name', v)),
      text('Version', d.version, v => editor.setDocument('version', v)),
      text('Description', d.description, v => editor.setDocument('description', v), { lines: true }),
      starterLine(),
      { label: 'Systems', text: String(d.systems.length) }, { label: 'File', text: path },
      ...others(d, ['integrationVersion', 'id', 'version', 'name', 'description', 'schemas', 'mappingFiles', 'systems', 'flow']),
    ] }, outermost(), { title: 'Schemas', note: 'The schemas that the message parts use, each in one version.', lines: editor.schemaList().map(schemaLine), ...!d.schemas.length && { links: [], none: 'None yet. A schema is added here when a message part gets it.' } }];
  }
  if (e.kind === 'system') return [
    { title: 'System', lines: [text('Name', e.system.name, v => editor.setSystem(e, v)), ...others(e.system, ['id', 'name', 'interfaces'])] },
    { title: 'Interfaces', links: (e.system.interfaces ?? []).map(i => ({ key: `${e.key}/${i.id}`, text: i.name, note: i.protocol })), none: 'It offers no interface.', actions: [{ label: 'Add interface', title: 'Add an interface that this system offers', run: () => emit('interface') }] },
    ...model.value.starts(e.system) ? [outermost()] : [],
  ];
  if (e.kind === 'interface') {
    const f = family(e.face.protocol), n = model.value.callsTo(e.face).length, set = (key: InterfaceKey) => (v: string) => editor.setInterface(e, key, v);
    // What the file has is always shown, also when it does not fit the protocol.
    const methods = ['', ...METHODS, ...e.face.method && !METHODS.includes(e.face.method) ? [e.face.method] : []].map(m => ({ value: m, label: m || 'Not set' }));
    return [
      { title: 'Interface', note: n > 1 ? `Used by ${n} calls. A change here applies to all of them.` : undefined, lines: [
        text('Name', e.face.name, set('name')),
        text('Logical name', e.face.logicalName, set('logicalName')),
        text('Protocol', e.face.protocol, set('protocol'), { suggestions: PROTOCOLS }),
        ...f === 'http' || e.face.method !== undefined ? [text('Method', e.face.method, set('method'), { options: methods })] : [],
        text(f === 'messaging' ? 'Destination address' : f === 'soap' ? 'Endpoint address' : 'Address', e.face.address, set('address')),
        ...others(e.face, ['id', 'name', 'logicalName', 'protocol', 'method', 'address', 'status', 'messages']),
      ] },
      {
        title: 'Messages', none: 'It has no messages yet.',
        links: [
          ...e.face.messages.map((m, i) => ({ key: `${e.key}/${i}`, text: messageLabel(m, f), note: m.parts?.map(p => partLabel(p.kind, f)).join(', ') || 'no content' })),
          ...e.face.status ? [{ key: `${e.key}/${e.face.status.id}`, text: statusLabel[f], note: 'which answer came back' }] : [],
        ],
        actions: [
          ...messageKinds(e.face).map(k => add(`Add ${lower(k.label)}`, `Add this message to ${e.face.name}`, () => editor.addMessage(e, k.kind))),
          ...!e.face.status && e.face.messages.some(m => m.kind !== 'request') ? [add(`Add ${lower(statusLabel[f])}`, 'Add a value that says which answer came back, for mappings to read or fill', () => editor.addStatus(e))] : [],
        ],
      },
      { title: 'Calls', links: model.value.callsTo(e.face).map(c => callLink(c)), none: 'No call uses it.', actions: [{ label: 'Add call', title: 'Add a call that uses this interface', run: () => emit('call', { face: e.key }) }] },
    ];
  }
  if (e.kind === 'message') {
    const f = family(e.face.protocol), m = e.message, free = partKinds(e.face, m).filter(k => !m.parts?.some(p => p.kind === k.kind));
    return [
      { title: 'Message', lines: [
        ...m.kind !== 'request' || m.status !== undefined ? [text(f === 'http' ? 'Status code' : 'Status', m.status, v => editor.setMessage(e, 'status', v), f === 'messaging' ? { hint: 'For example ACK or NACK' } : {})] : [],
        text('Description', m.description, v => editor.setMessage(e, 'description', v), { lines: true }),
        ...others(m, ['kind', 'status', 'description', 'parts']),
      ] },
      { title: 'Parts', links: (m.parts ?? []).map(p => ({ key: `${e.key}/${p.id}`, text: partLabel(p.kind, f), note: schemaText(p.schema) })), none: 'It has no content.', actions: free.map(k => add(`Add ${lower(k.label)}`, `Add this part to the message`, () => editor.addPart(e, k.kind))) },
    ];
  }
  if (e.kind === 'part') {
    const kinds = e.message ? partKinds(e.face, e.message).map(k => ({ value: k.kind, label: k.label })) : [], now = e.part.kind ?? '';
    return [{ title: e.message ? 'Message part' : 'Status', note: e.message ? undefined : 'It says which response or error came back. A mapping can read or fill it like a part of a message.', lines: [
      ...e.message ? [text('Kind', now, v => editor.setPart(e, v), { options: kinds.some(k => k.value === now) ? kinds : [{ value: now, label: now || 'Not set' }, ...kinds] })] : [],
      schemaChoice(e),
      ...others(e.part, ['id', 'kind', 'schema']),
    ] }];
  }
  const u = e.use, face = u.system && u.face ? `${u.system.id}/${u.face.id}` : '';
  return [
    { title: 'Call', lines: [
      { ...text('Interface', face, v => editor.setCallInterface(e, v), { options: [...face ? [] : [{ value: '', label: `${u.call.interface} does not exist` }], ...interfaceOptions(editor)] }), ...face && { links: [{ key: face, text: 'Show the interface' }] } },
      ...u.system ? [{ label: 'System', links: [{ key: u.system.id, text: u.system.name }] }] : [],
      { ...text('Called by', u.caller ? callKey(u.caller.id) : '', v => editor.setCaller(e, model.value.entity(v || undefined) as Of<'call'> | undefined), { options: callerOptions(editor, e) }), ...u.caller && { links: [{ key: callKey(u.caller.id), text: 'Show the caller' }] } },
      ...others(u.call, ['id', 'interface', 'fills', 'notMapped', 'calls']),
    ] },
    { title: 'Calls made during it', links: u.calls.map(c => callLink(c, false)), none: 'None', actions: [{ label: 'Add call', title: `Add a call that ${u.systemName} makes during this one`, run: () => emit('call', { caller: e.key }) }] },
    { title: 'Message parts', lines: sections.flatMap(s => s.parts.map(p => ({ label: [s.label, p.label].filter(Boolean).join(' · '), text: p.origin ?? 'Nothing to map', quiet: !p.origin }))), actions: [{ label: 'Show in Details', title: 'Show this call with its fields and mappings', run: () => emit('details') }] },
  ];
});
/** The calls that start the integration. */
const outermost = (): Part => ({ title: 'First calls', links: model.value.outermost().map(c => callLink(c, false)), none: 'There are no calls yet.', actions: [{ label: 'Add call', title: 'Add a call that the starting system makes', run: () => emit('call', {}) }] });
function starterLine(): Line {
  const { doc } = model.value, now = doc.systems.find(s => model.value.starts(s));
  return { ...text('Started by', now?.id ?? '', v => editor.setStarter(v), { options: [...now ? [] : [{ value: '', label: 'A system that does not exist' }], ...doc.systems.map(s => ({ value: s.id, label: s.name }))] }), ...now && { links: [{ key: now.id, text: 'Show the system' }] } };
}
/** A schema that the integration lists. There is something to choose when the project has other versions or copies of it. */
function schemaLine(x: ReturnType<IntegrationEditor['schemaList']>[number], i: number): Line {
  const label = x.file?.doc.name ?? x.others[0]?.doc.name ?? x.ref.document, version = (s: { path: string; doc: { version: string } }) => `${s.doc.version}, ${s.path}`, missing = `${x.ref.version} (not found)`;
  const links = x.file ? [{ key: `schema:${i}`, text: 'Show the schema', note: `used by ${x.parts} ${x.parts === 1 ? 'part' : 'parts'}`, run: () => emit('schema', x.file!.path) }] : undefined;
  if (!x.others.length) return { label, input: undefined, text: x.file ? version(x.file) : missing, links };
  return { ...text(label, x.file?.path ?? '', v => editor.setSchemaFile(i, v), { options: [...x.file ? [{ value: x.file.path, label: version(x.file) }] : [{ value: '', label: missing }], ...x.others.map(s => ({ value: s.path, label: version(s) }))] }), links };
}
function schemaChoice(e: Of<'part'>): Line {
  const ref = e.part.schema, options = schemaOptions(editor), file = ref && editor.schemaList().find(s => s.ref.document === ref.document)?.file, exists = file?.doc.definitions.some(d => d.id === ref?.definition);
  const now = !ref ? '' : schemaValue(file?.path ?? '', ref.definition), known = options.some(o => o.value === now);
  return {
    ...text('Schema', now, v => { const at = v.lastIndexOf('#'); return editor.setSchema(e, v ? { path: v.slice(0, at), definition: v.slice(at + 1) } : undefined); }, {
      options: [{ value: '', label: 'No schema assigned yet' }, ...ref && !known ? [{ value: now, label: schemaText(ref) }] : [], ...options],
      hint: options.some(o => o.group?.endsWith('(not used here yet)')) ? 'A schema that is not used here yet is added to the schemas of the integration.' : undefined,
    }),
    links: [...exists ? [{ key: 'show', text: 'Show the schema', note: `${file!.doc.name ?? file!.doc.id} ${file!.doc.version}`, run: () => emit('schema', file!.path, ref!.definition) }] : [], { key: 'all', text: 'Show all schemas', run: () => emit('schemas') }],
  };
}
function schemaText(ref?: { document: string; definition: string }) {
  if (!ref) return 'No schema assigned yet';
  const doc = schemas.document(ref.document), definition = schemas.definition(ref.definition);
  return `${definition?.name ?? ref.definition ?? 'unknown'}, ${doc ? `${doc.name ?? doc.id} ${doc.version}` : `${ref.document ?? 'unknown'} (not found)`}`;
}

const kinds: Record<Entity['kind'], string> = { system: 'System', interface: 'Interface', message: 'Message', part: 'Message part', call: 'Call' };
const title = computed(() => item.value ? model.value.title(item.value) : model.value.doc.name ?? 'Integration');
const kind = computed(() => { const e = item.value; return !e ? 'Integration' : e.kind === 'part' && !e.message ? 'Status of the interface' : kinds[e.kind]; });
const own = computed(() => item.value ? findingsOf(item.value, findings) : findings.filter(f => f.at.id === model.value.doc.id || !Object.values(f.at).some(x => x !== undefined)));
const removal = computed(() => {
  const e = item.value;
  if (e?.kind !== 'call') return e && editor.removal(e);
  const c = editor.removeCall(e), count = (u: typeof e.use): number => u.calls.reduce((n, x) => n + 1 + count(x), 0), n = count(e.use);
  return 'edit' in c ? { what: `Remove this call${n ? ` and the ${n === 1 ? 'call' : `${n} calls`} made during it` : ''}`, edit: c.edit } : { ...c, calls: [] };
});
const follow = (l: Link) => l.run ? l.run() : emit('show', l.key);

const frame = useTemplateRef('frame');
/** Puts the focus on the first thing to fill in, or on the panel. */
defineExpose({ focus() { const body = frame.value?.body; (body?.querySelector<HTMLElement>('input, select, textarea') ?? body)?.focus(); } });
</script>
<template>
  <PropertiesFrame ref="frame" :title :kind :findings="own" :names @close="emit('close')">
    <template v-if="item && model.trail(item).length" #trail>{{ model.trail(item).join(' / ') }}</template>
    <section v-for="p in parts" :key="p.title" :aria-label="p.title">
      <h3>{{ p.title }}</h3>
      <p v-if="p.note" class="note muted">{{ p.note }}</p>
      <dl v-if="p.lines?.length">
        <template v-for="l in p.lines" :key="l.label">
          <PropertyInput v-if="l.input" :label="l.label" :input="l.input"><p v-for="x in l.links" :key="x.key" class="lead"><button class="link" @click="follow(x)">{{ x.text }}</button><span v-if="x.note" class="muted">, {{ x.note }}</span></p></PropertyInput>
          <template v-else><dt>{{ l.label }}</dt><dd :class="{ muted: l.quiet }">{{ l.text }}<p v-for="x in l.links" :key="x.key" class="lead"><button class="link" @click="follow(x)">{{ x.text }}</button><span v-if="x.note" class="muted">, {{ x.note }}</span></p></dd></template>
        </template>
      </dl>
      <ul v-if="p.links?.length" class="links"><li v-for="l in p.links" :key="l.key"><button class="link" @click="follow(l)">{{ l.text }}</button><span v-if="l.note" class="muted">, {{ l.note }}</span></li></ul>
      <p v-else-if="p.links" class="muted">{{ p.none }}</p>
      <div v-if="p.actions?.length" class="actions"><button v-for="a in p.actions" :key="a.label" class="bordered" :title="a.title" @click="a.run">{{ a.label }}</button></div>
    </section>
    <p v-if="!item" class="muted">Select a system or a call to see its properties.</p>
    <div v-if="removal" class="foot">
      <button v-if="'edit' in removal" class="bordered" @click="emit('remove')">{{ removal.what }}</button>
      <template v-else>
        <p class="muted">{{ removal.refused }}</p>
        <details v-if="removal.calls.length && item?.kind !== 'interface'" open>
          <summary><Icon name="chevron" />Where it is used</summary>
          <ul><li v-for="(c, i) in removal.calls" :key="i"><button class="link" @click="emit('show', c.key)">{{ c.text }}</button></li></ul>
        </details>
      </template>
    </div>
  </PropertiesFrame>
</template>
<style scoped>
.lead { padding: 4px 0; overflow-wrap: anywhere; }
.links li { padding: 3px 0; overflow-wrap: anywhere; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
</style>
