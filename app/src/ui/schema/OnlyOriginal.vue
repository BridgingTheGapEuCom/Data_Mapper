<script lang="ts">
import { ref } from 'vue';
/** It stays open while one looks at one field after the other. */
const open = ref(false);
</script>
<script setup lang="ts">
// What the original says about the selected field or definition, and UDM does not. It is only for reading. Everything
// that is not certain is said to be so: an unknown word is never explained, and nothing found is not "nothing there".
import { computed } from 'vue';
import { placesIn } from '../../domain/convert/companion';
import type { OriginalFact } from '../../domain/convert/onlyOriginal';
import { older } from '../../domain/convert/reread';
import type { Definition } from '../../domain/formats';
import { fileName } from '../../domain/project';
import type { Item, SchemaModel } from '../../domain/schema';
import type { Original, Said } from '../convert/original';
import Icon from '../Icon.vue';

const { model, item, origin, said } = defineProps<{ model: SchemaModel; /** Without it, this is about the schema itself. */ item?: Item; origin: Original; said: Said }>();
const emit = defineEmits<{ definition: [id: string]; place: [id: string]; original: [path: string, line?: number]; connect: [] }>();

const formats: Record<string, string> = { 'json-schema': 'JSON Schema', openapi: 'OpenAPI', xsd: 'XSD' }, format = computed(() => formats[String(model.doc.source?.format)] ?? 'another format');
const known = (id: string) => { const key = model.own(id); return key === undefined ? undefined : model.item(key); };
/** The definitions behind the type that have no name are a part of the field. The first one with a name is a matter of its own. */
const behind = computed(() => { const all = item?.types ?? [], n = all.findIndex(d => d.name); return n < 0 ? { own: all } : { own: all.slice(0, n), named: all[n] as Definition }; });
const mine = computed(() => new Set(item ? [item.element?.id ?? item.definition.id, ...behind.value.own.map(d => d.id)] : []));
const about = (ids: Set<string>) => said.facts?.facts.filter(f => f.on.some(id => ids.has(id))) ?? [];
const facts = computed(() => !said.facts ? [] : item ? about(mine.value) : [...said.facts.whole, ...said.facts.facts.filter(f => !f.on.some(known))]);
const inNamed = computed(() => { const d = behind.value.named; return d && d.id !== item?.definition.id ? { d, n: about(new Set([d.id])).length } : undefined; });
/** What else the same place of the original describes, as far as the schema still has it. */
const others = (f: OriginalFact) => f.shared.filter(id => !mine.value.has(id)).flatMap(id => { const x = known(id); return x && (x.element || x.definition.name) ? [{ id, name: model.nameOfUse(x) }] : []; });
/** A change of the schema that the original cannot know. */
const added = computed(() => origin.state === 'connected' && item && (item.element || item.definition.name) ? !Object.hasOwn(placesIn(origin.companion), item.element?.id ?? item.definition.id) : false);
const places = computed(() => item?.definition.name ? model.placesOf(item.definition.id).length : 0);
/** A description of a service can have hundreds of remarks. What decides about a message comes first. */
const MOST = 50;
const count = (n: number, one: string, many = `${one}s`) => n ? [`${n.toLocaleString('en')} ${n === 1 ? one : many}`] : [];
const summary = computed(() => {
  const n = (e: OriginalFact['effect']) => facts.value.filter(f => f.effect === e).length;
  return [...count(n('rule'), 'rule'), ...count(n('maybe'), 'that may be a rule', 'that may be rules'), ...count(n('none'), 'remark')].join(', ');
});
const effects: Record<OriginalFact['effect'], string> = { rule: 'Decides which messages are valid', maybe: 'May decide which messages are valid', none: 'Does not decide which messages are valid' };
const states: Record<OriginalFact['state'], string> = { only: 'Not in UDM. The original keeps it as it is', simpler: 'UDM says something similar, but not the same. The original keeps it as it is' };
const pathOf = (f: OriginalFact) => origin.state === 'connected' ? origin.files[f.file]?.path : undefined;
const whole = computed(() => new Set(said.facts?.facts.flatMap(f => f.on.filter(id => { const x = known(id); return x && (x.element || x.definition.name); }))).size);
</script>
<template>
  <section class="only" aria-label="Only in the original">
    <p v-if="origin.state === 'reading' || (origin.state === 'connected' && !said.facts && !said.problem)" class="note muted" role="status">Looking at what only the original says…</p>
    <template v-else-if="origin.state === 'apart'">
      <p class="note muted">It is not known what else the original says here{{ origin.problem ? `. ${origin.problem.replace(/\.$/, '')}` : ', because the schema is not connected with it' }}.</p>
      <button v-if="item" class="bordered" title="Find out where each field comes from in the file that this schema was made from. The schema stays as it is." @click="emit('connect')">Connect with the original</button>
    </template>
    <p v-else-if="said.problem" class="note unknown" role="status">It is not known what else the original says here. {{ said.problem.replace(/\.$/, '') }}.</p>
    <template v-else>
      <details v-if="facts.length" :open @toggle="open = ($event.target as HTMLDetailsElement).open">
        <summary><Icon name="chevron" />Only in the original ({{ format }}): {{ summary }}</summary>
        <p class="note muted">This is read from the original, and cannot be changed here.{{ item ? '' : ' It is about the file as a whole, or about something that is not in the schema any more.' }}</p>
        <ul>
          <li v-for="(f, i) in facts.slice(0, MOST)" :key="i">
            <h4>{{ f.title }}<template v-if="f.value !== undefined">: {{ f.value }}</template></h4>
            <p>{{ f.entries ? 'About each entry of the list: ' : '' }}{{ f.text }}</p>
            <p :class="['effect', f.effect]">{{ effects[f.effect] }}.</p>
            <p class="note muted">{{ states[f.state] }}.</p>
            <p v-if="others(f).length || (item?.definition.name && places > 1)" class="note">The original says this once for several places.
              <template v-if="item?.definition.name && places > 1">It holds everywhere {{ item.definition.name }} is used ({{ places }} places). </template>
              <template v-if="others(f).length">Also for: <template v-for="(o, k) in others(f).slice(0, 5)" :key="o.id">{{ k ? ', ' : '' }}<button class="link" @click="emit('place', o.id)">{{ o.name }}</button></template>{{ others(f).length > 5 ? ` and ${(others(f).length - 5).toLocaleString('en')} more` : '' }}.</template>
            </p>
            <p v-if="f.reusable" class="note muted">It is in a reusable part of the original, which can also be used where this schema does not show it.</p>
            <p class="note"><template v-if="f.key">Written as <code>{{ f.key }}</code> in </template><button v-if="pathOf(f)" class="link" :aria-label="`Show ${f.title} in ${fileName(pathOf(f)!)}${f.line ? `, line ${f.line}` : ''}`" @click="emit('original', pathOf(f)!, f.line)">{{ fileName(pathOf(f)!) }}{{ f.line ? `, line ${f.line}` : '' }}</button></p>
          </li>
          <li v-if="facts.length > MOST" class="muted">and {{ (facts.length - MOST).toLocaleString('en') }} more. "Compare with the original" has a report with everything.</li>
        </ul>
      </details>
      <p v-else-if="added" class="note muted">This was added after the import. The original does not have it.</p>
      <p v-else-if="item" class="note muted">Nothing more was found in the original ({{ format }}) for this.</p>
      <p v-if="inNamed?.n" class="note">{{ count(inNamed.n, 'more thing').join('') }} only in the original about <button class="link" :aria-label="`Show what only the original says about ${inNamed.d.name}`" @click="open = true; emit('definition', inNamed.d.id)">{{ inNamed.d.name }}</button>.</p>
      <p v-if="!item && whole" class="note muted">The original says more about {{ whole.toLocaleString('en') }} {{ whole === 1 ? 'field or definition' : 'fields and definitions' }}. Select one to see it.</p>
      <p v-if="(facts.length || !item) && older(origin.companion)" class="note muted">The original was read in an older way. Some of this may have a place in UDM now. "Read the original again" is in the properties of the schema.</p>
    </template>
  </section>
</template>
<style scoped>
h4 { margin: 0; font-size: inherit; font-weight: var(--strong); overflow-wrap: anywhere; }
summary svg { flex: none; }
details li { padding: 6px 0 6px 16px; }
details li + li { border-top: 1px solid var(--line); }
details > .note { padding-left: 16px; }
.effect { font-size: var(--text-small); }
.effect.rule, .unknown { color: var(--warning); }
code { font-family: var(--code); overflow-wrap: anywhere; }
</style>
