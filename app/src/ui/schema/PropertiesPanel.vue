<script setup lang="ts">
// What the selected field or definition says. A field and the definitions behind its type are kept apart, because a
// definition can be shared with other fields.
import { computed } from 'vue';
import type { Finding } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { findingText } from '../../domain/describe';
import type { Definition, Element } from '../../domain/formats';
import { elementName, type SchemaModel, type Use } from '../../domain/schema';
import Icon from '../Icon.vue';

const { model, selected, findings, names, path, copies } = defineProps<{ model: SchemaModel; selected?: string; findings: Finding[]; names: Map<string, string>; path: string; copies: string[] }>();
/** "definition" shows a definition; "place" shows a field, or a definition that uses another one. */
const emit = defineEmits<{ definition: [id: string]; place: [id: string]; close: [] }>();

interface Line { label: string; text: string; definition?: Definition; quiet?: boolean }
interface Section { title: string; note?: string; definition?: Definition; lines: Line[]; uses?: Use[] }

const item = computed(() => selected ? model.item(selected) : undefined);
const json = (v: unknown) => JSON.stringify(v);
const yes = (v: unknown, none: string) => v === undefined ? { text: none, quiet: true } : { text: v === true ? 'Yes' : v === false ? 'No' : `${json(v)} (not valid)` };
const roles: Record<string, string> = { property: 'Property (JSON field)', element: 'Element (XML)', attribute: 'Attribute (XML)', text: 'Text of an XML element' };
const limits: Record<string, string> = { enum: 'Allowed values', pattern: 'Pattern', minLength: 'Minimum length', maxLength: 'Maximum length', minimum: 'Minimum', maximum: 'Maximum' };
/** Everything that the application does not know is still shown, as it is written in the file. */
const others = (o: object, known: string[]): Line[] => Object.entries(o).filter(([k]) => !known.includes(k)).map(([k, v]) => ({ label: `"${k}"`, text: json(v) }));

function fieldLines(e: Element, owner: Definition): Line[] {
  return [
    { label: 'Name', text: e.name?.trim() ? e.name : 'No name', quiet: !e.name?.trim() },
    { label: 'Description', ...e.description === undefined ? { text: 'None', quiet: true } : { text: String(e.description) } },
    { label: 'Type', text: model.missing(e.type) ? 'A definition that is not in this schema' : model.typeText(e.type) },
    { label: 'Required', ...yes(e.required, 'Not stated') },
    { label: 'Nullable', ...yes(e.nullable, 'Not stated') },
    { label: 'Role', text: e.role ? roles[e.role] ?? `${e.role} (not supported)` : 'Not stated', quiet: !e.role },
    { label: 'Sensitive', ...yes(e.sensitive, 'Not decided') },
    { label: 'Default', ...e.default === undefined ? { text: 'None', quiet: true } : { text: json(e.default) } },
    { label: 'Belongs to', text: model.nameOf(owner), definition: owner },
    ...others(e, ['id', 'name', 'description', 'type', 'required', 'nullable', 'role', 'sensitive', 'default']),
  ];
}
function definitionLines(d: Definition): Line[] {
  const t = d.type, list = 'array' in t ? t.array : undefined, object = 'object' in t ? t.object : undefined;
  const elements = new Map(object?.elements.map(e => [e.id, elementName(e)]));
  const items = list && model.typesOf(list.items)[0];
  return [
    { label: 'Type', text: model.missing(t) ? 'Uses a definition that is not in this schema' : model.typeText(t) },
    ...list ? [
      { label: 'Minimum items', ...list.minItems === undefined ? { text: 'None', quiet: true } : { text: json(list.minItems) } },
      { label: 'Maximum items', ...list.maxItems === undefined ? { text: 'None', quiet: true } : { text: json(list.maxItems) } },
      ...items ? [{ label: 'Items', text: model.nameOf(items), definition: items }] : [],
      ...others(list, ['items', 'minItems', 'maxItems']),
    ] : [],
    ...object ? [
      { label: 'Fields', text: String(object.elements.length) },
      ...(object.composition ?? []).map(c => c.kind === 'oneOf' && Array.isArray(c.options)
        ? { label: c.required ? 'Exactly one of' : 'At most one of', text: c.options.map(o => [o].flat().map(id => elements.get(id) ?? 'a field that is not here').join(' + ')).join(' or ') }
        : { label: 'Rule', text: `${json(c)} (not supported)` }),
      ...others(object, ['elements', 'composition']),
    ] : [],
    ...(d.constraints ?? []).map(c => ({ label: limits[c.kind] ?? `"${c.kind}"`, text: c.kind === 'enum' && Array.isArray(c.value) ? c.value.map(v => typeof v === 'string' ? v || '""' : json(v)).join(', ') : typeof c.value === 'string' ? c.value : json(c.value) })),
    ...others(d, ['id', 'name', 'type', 'constraints']),
  ];
}

const sections = computed((): Section[] => {
  const x = item.value;
  if (!x) return [];
  const about = (d: Definition, title: string): Section => ({ title: d.name ? `${title}: ${d.name}` : title, note: d.name ? 'Reusable definition' : 'Anonymous definition, only for this place', definition: d, lines: definitionLines(d), uses: d.name ? model.placesOf(d.id) : undefined });
  if (!x.element) return [{ title: 'Definition', lines: definitionLines(x.definition), uses: model.placesOf(x.definition.id) }];
  // A list has a definition for itself and one for its items.
  return [{ title: 'Field', lines: fieldLines(x.element, x.definition) }, ...x.types.map((d, i) => about(d, 'array' in d.type ? 'List' : i && 'array' in x.types[i - 1].type ? 'List item' : 'Type'))];
});
const title = computed(() => { const x = item.value; return !x ? model.doc.name ?? 'Schema' : x.element ? elementName(x.element) : model.nameOf(x.definition); });
const kind = computed(() => { const x = item.value; return !x ? 'Schema' : x.element ? 'Field' : x.definition.name ? 'Reusable definition' : 'Anonymous definition'; });
/** The findings of the field or definition itself, and of the definitions that are shown with it. */
const own = computed(() => { const x = item.value; return x ? findings.filter(f => [x.element?.id ?? x.definition.id, ...x.element ? x.types.map(d => d.id) : []].includes(f.at.id ?? '')) : findings.filter(f => !model.own(f.at.id ?? '')); });
const about = computed((): Line[] => {
  const d = model.doc, named = d.definitions.filter(x => x.name).length;
  return [
    { label: 'Name', text: d.name ?? 'No name', quiet: !d.name },
    { label: 'Version', text: String(d.version) },
    { label: 'File', text: path },
    { label: 'Definitions', text: `${named} reusable, ${d.definitions.length - named} anonymous` },
    ...others(d, ['id', 'version', 'name', 'definitions', 'udmVersion']),
  ];
});
const words = { error: 'Error', warning: 'Warning', accepted: 'Accepted', info: 'Note' };
</script>
<template>
  <section class="properties" aria-label="Properties">
    <header>
      <div class="name"><h2 class="cut" :title>{{ title }}</h2><p class="muted cut">{{ kind }}</p></div>
      <button class="icon" aria-label="Close the properties" title="Close" @click="emit('close')"><Icon name="close" /></button>
    </header>
    <div class="body" tabindex="0" role="group" :aria-label="`Properties of ${title}`">
      <p v-if="item && selected?.includes('/')" class="trail muted">{{ model.trail(selected) }}</p>
      <ul v-if="own.length" class="findings"><li v-for="f in own" :key="f.message"><strong :class="f.severity">{{ words[f.severity] }}:</strong> {{ findingText(f, names) }}</li></ul>
      <template v-if="!item">
        <dl><template v-for="l in about" :key="l.label"><dt>{{ l.label }}</dt><dd :class="{ muted: l.quiet }">{{ l.text }}</dd></template></dl>
        <p v-for="c in copies" :key="c" class="copy">The same version of this schema is also in <span class="path">{{ c }}</span>. A change to one file does not change the other.</p>
        <p class="muted">Select a field or a definition to see its properties.</p>
      </template>
      <section v-for="(s, i) in sections" :key="i" :aria-label="s.title">
        <h3>{{ s.title }}</h3>
        <p v-if="s.note" class="note muted">{{ s.note }}</p>
        <dl>
          <template v-for="l in s.lines" :key="l.label">
            <dt>{{ l.label }}</dt>
            <dd :class="{ muted: l.quiet }"><button v-if="l.definition" class="link" :title="`Show the definition ${l.text}`" @click="emit('definition', l.definition.id)">{{ l.text }}</button><template v-else>{{ l.text }}</template></dd>
          </template>
        </dl>
        <button v-if="s.definition" class="bordered" :aria-label="`Show definition: ${model.nameOf(s.definition)}`" @click="emit('definition', s.definition.id)">Show definition</button>
        <details v-if="s.uses?.length" :open="!item?.element">
          <summary><Icon name="chevron" />{{ item?.element || item?.definition.name ? `Used in ${s.uses.length} ${s.uses.length === 1 ? 'place' : 'places'}` : 'Belongs to' }}</summary>
          <ul><li v-for="(u, k) in s.uses" :key="k"><button class="link" @click="emit('place', u.element?.id ?? u.definition.id)">{{ model.nameOfUse(u) }}</button></li></ul>
        </details>
        <p v-else-if="s.uses" class="muted">No other definition uses it.</p>
      </section>
    </div>
  </section>
</template>
<style scoped>
.properties { display: flex; flex-direction: column; height: 100%; min-width: 0; background: var(--panel); }
header { display: flex; align-items: center; gap: 8px; flex: none; padding: 6px 6px 6px var(--edge); border-bottom: 1px solid var(--line); }
.name { flex: 1; min-width: 0; }
h2 { font-size: var(--text-title); }
.name p { font-size: var(--text-small); }
.body { flex: 1; min-height: 0; overflow: auto; padding: 8px var(--edge) 16px; }
.trail { overflow-wrap: anywhere; font-size: var(--text-small); margin-bottom: 8px; }
.body > section + section { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--line); }
h3 { margin: 0; font-size: inherit; font-weight: var(--strong); overflow-wrap: anywhere; }
.note { font-size: var(--text-small); }
dl { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 4px 10px; margin: 6px 0 8px; }
dt { color: var(--muted); overflow-wrap: anywhere; }
dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
.link { padding: 0; min-height: 0; text-align: left; color: var(--accent); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; }
details { margin-top: 6px; }
summary { display: flex; align-items: center; gap: 2px; min-height: var(--control-height); cursor: pointer; list-style: none; border-radius: var(--radius); }
summary::-webkit-details-marker { display: none; }
summary svg { width: 14px; height: 14px; color: var(--muted); }
[open] > summary svg { transform: rotate(90deg); }
ul { list-style: none; }
details li { padding: 3px 0 3px 16px; }
.findings { margin-bottom: 10px; }
.findings li { padding: 2px 0; }
strong.error { color: var(--error); }
strong.warning { color: var(--warning); }
.copy { margin-bottom: 8px; }
.path { overflow-wrap: anywhere; }
</style>
