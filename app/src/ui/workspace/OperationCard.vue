<script setup lang="ts">
// The card of one operation, or a choice between the operations of a field. It grows and shrinks as the same element,
// so its state, its scroll position and the architect's place in the workspace stay.
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import type { Branch } from '../../domain/cells';
import type { Relation } from '../../domain/connections';
import type { Removal } from '../../domain/edit';
import { describe, findingText } from '../../domain/describe';
import type { Finding } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { mappingsOf } from '../../domain/project';
import Icon from '../Icon.vue';
import { useLocked, useSession, type Doc } from '../session';
import { checkOf, type Accepted, type Draft, type Reading, type RuleAt } from '../../domain/ruleEdit';
import type { Operand } from '../../domain/formats';
import type { Around, ConditionAt, ConditionDraft } from '../../domain/conditionEdit';
import ConditionForm from './ConditionForm.vue';
import type { ValueGroup } from '../../domain/valueEdit';
import RuleForm from './RuleForm.vue';
import AboutMapping, { type MappingCard } from './AboutMapping.vue';
import ValueList from './ValueList.vue';

export interface FieldName { field: string; place: string }
const { doc, relations, chosen, names, findings, fieldName, titleOf, textOf, note, branches, removal, rule, write, condition, writeCondition, around, unchangeable, left, values, outerOf, inner, self, accepted, accept, subject, at } = defineProps<{
  doc: Doc; relations: Relation[]; chosen?: string; names: Map<string, string>; findings: Map<string, Finding[]>;
  fieldName: (key: string) => FieldName; titleOf: (r: Relation) => string; textOf: (r: Relation) => string; note?: { title: string; text: string }; branches?: Branch[]; removal?: Removal; /** The rule that is being written. */ rule?: RuleAt; write: (draft: Draft) => Promise<string | undefined>;
  /** The condition that is being written. */ condition?: ConditionAt; writeCondition: (draft: ConditionDraft) => Promise<string | undefined>;
  /** The conditions around a rule that can be changed here, from the outside in. */ around?: Around[];
  /** Why the rule cannot be changed here; an empty text when it can. */ unchangeable?: string; /** The field is left out by an entry of its own. */ left?: boolean;
  /** The named values, when the card lists them. */ values?: ValueGroup[];
  /** The rule of a loop, or of a reused mapping, around the one that is shown. */ outerOf: (operation: string) => Relation | undefined; /** The card was reached from the one of a rule inside. */ inner?: boolean;
  /** The mapping itself, when the card is about it. */ self?: MappingCard;
  /** The accepted warnings of a rule that can be changed here. */ accepted?: { entry: Accepted; index: number }[]; accept: (f: Finding, reason: string) => Promise<string | undefined>; subject?: string; at: { x: number; y: number; right?: number };
}>();
const large = defineModel<boolean>('large', { required: true });
const emit = defineEmits<{ close: []; choose: [relation: string | undefined]; outer: [relation: Relation]; back: []; field: [key: string]; together: []; remove: []; change: []; fill: []; cancel: []; condition: [id?: string]; other: []; uncondition: [id: string]; value: [group: ValueGroup, name?: string]; unvalue: [group: ValueGroup, name: string]; pick: [done: (o: Operand) => void, at?: Reading]; unaccept: [index: number] }>();
const locked = useLocked(), session = useSession(), box = useTemplateRef('box');

const relation = computed(() => relations.find(r => r.id === chosen));
const unit = computed(() => session.unitOf(doc));
const found = computed(() => unit.value && mappingsOf(unit.value).find(m => m.mapping.id === relation.value?.mapping));
const about = computed(() => relation.value && found.value && describe(relation.value.operations, found.value.mapping, found.value.doc.mappings, names));
const uses = computed(() => found.value && doc.kind === 'integration' ? session.usesOf(found.value.path, found.value.mapping.id) : 0);
const heading = computed(() => condition ? `${condition.condition ? 'Condition' : 'New condition'} for ${condition.fields[0]}${condition.fields.length > 1 ? ` and ${condition.fields.length - 1} more` : ''}` : rule?.value ? rule.value.was === undefined ? 'New named value' : `Named value ${rule.value.was}` : values && !rule ? 'Named values' : self && !rule ? 'About this mapping' : rule ? `${rule.operation || rule.draft.kind === 'omit' ? 'Rule' : 'New rule'} for ${rule.several ? 'the fields of ' : ''}${fieldName(rule.key).field.split(' / ').at(-1)}` : relation.value ? titleOf(relation.value) : note?.title ?? (branches ? `Condition for ${fieldName(branches[0].relation.target).field.split(' / ').at(-1)}` : `Mappings of ${subject}`));
// The other fields of the same copy.
const others = computed(() => relation.value ? relations.filter(r => r.part === relation.value!.part && r.operations.join() === relation.value!.operations.join() && r !== relation.value && r.operations.length) : []);
const byRole = (role: string) => relation.value?.sources.filter(s => s.role === role) ?? [];
const notes = computed(() => findings.get(relation.value?.id ?? '') ?? []);

const focus = async () => { await nextTick(); box.value?.focus({ preventScroll: true }); };
watch(() => [chosen, subject], () => { box.value?.scrollTo(0, 0); });
defineExpose({ focus });
const pick = (id?: string) => { emit('choose', id); focus(); };
const escape = () => { if (large.value) large.value = false; else emit('close'); };
const fields = ref(false);
/** The warning that is being accepted, by its message. */
const accepting = ref<string>(), reason = ref(''), wrong = ref('');
const entryOf = (f: Finding) => accepted?.find(a => f.message.includes(`[${a.entry.check}]: `) || f.message.includes(`accepted "${a.entry.check}"`));
watch(() => chosen, () => { accepting.value = undefined; });
async function start(f: Finding) { accepting.value = f.message; reason.value = wrong.value = ''; await nextTick(); box.value?.querySelector<HTMLElement>('.reason input')?.focus(); }
async function give(f: Finding) { wrong.value = await accept(f, reason.value) ?? ''; if (!wrong.value) { accepting.value = undefined; focus(); } }
</script>
<template>
  <div class="card" :class="{ large, writing: rule || condition || values || self }" role="dialog" :aria-label="heading" :style="large ? {} : { [at.right === undefined ? 'left' : 'right']: `max(8px, min(${at.right ?? at.x}px, 100% - var(--card) - 8px))`, top: `${at.y}px`, maxHeight: `calc(100% - ${at.y + 8}px)` }" @keydown.esc.stop="escape">
    <header>
      <button v-if="!rule && !condition && relation && subject && relations.length > 1" class="icon" aria-label="Back to the list" title="Back to the list" @click="pick()"><Icon name="chevron" class="back" /></button>
      <button v-if="inner && !rule && !condition" class="icon" aria-label="Back to the rule inside" title="Back to the rule inside" @click="emit('back')"><Icon name="chevron" class="back" /></button>
      <h2 class="cut">{{ heading }}</h2>
      <button v-if="!rule && !condition && relation && !large" class="icon" aria-label="Reveal related fields" title="Reveal related fields" @click="emit('together')"><Icon name="together" /></button>
      <button class="icon" :aria-expanded="large" :aria-label="large ? 'Collapse the card' : 'Expand the card'" :title="large ? 'Collapse' : 'Expand'" @click="large = !large"><Icon :name="large ? 'smaller' : 'larger'" /></button>
      <button class="icon" aria-label="Close the card" title="Close" @click="emit('close')"><Icon name="close" /></button>
    </header>
    <div ref="box" class="content" tabindex="-1">
      <RuleForm v-if="rule" :key="JSON.stringify([rule.key, rule.operation, rule.several, rule.value])" :at="rule" :write @cancel="emit('cancel')" @pick="(done, from) => emit('pick', done, from)" />
      <ConditionForm v-else-if="condition" :key="`${condition.key} ${condition.condition}`" :at="condition" :write="writeCondition" @cancel="emit('cancel')" @pick="emit('pick', $event)" />
      <ValueList v-else-if="values" :groups="values" @edit="(g, name) => emit('value', g, name)" @remove="(g, name) => emit('unvalue', g, name)" />
      <AboutMapping v-else-if="self" v-bind="self" />
      <template v-else-if="!relation && note">
        <p>{{ note.text }}</p>
        <div v-if="left" class="foot"><button class="bordered" @click="emit('change')">Change this rule</button><button class="bordered" @click="emit('fill')">No longer leave it out</button></div>
      </template>
      <template v-else-if="!relation && branches"><ol class="choice" aria-label="Branches, of which one is used">
        <li v-for="b in branches" :key="b.relation.id"><button @click="pick(b.relation.id)"><strong class="word">{{ b.word }}</strong> {{ b.test }} → {{ b.text }}</button></li>
      </ol>
      <div v-if="!locked" class="foot"><button class="bordered" @click="emit('other')">Fill it in other cases</button></div></template>
      <ul v-else-if="!relation" class="choice">
        <li v-for="r in relations" :key="r.id"><button @click="pick(r.id)"><strong>{{ titleOf(r) }}</strong> <span class="muted">{{ fieldName(r.target).field.split(' / ').at(-1) }}</span> {{ textOf(r) }}</button></li>
      </ul>
      <template v-else>
        <p v-if="about?.about">{{ about.about }}</p>
        <dl>
          <dt>Fills</dt>
          <dd><button class="field" @click="emit('field', relation.target)">{{ fieldName(relation.target).field }}</button> <span class="muted">{{ fieldName(relation.target).place }}</span></dd>
          <template v-if="byRole('value').length">
            <dt>From</dt>
            <dd v-for="s in byRole('value')" :key="s.key"><button class="field" @click="emit('field', s.key)">{{ fieldName(s.key).field }}</button> <span class="muted">{{ fieldName(s.key).place }}</span></dd>
          </template>
          <template v-if="byRole('condition').length">
            <dt>Depends on</dt>
            <dd v-for="s in byRole('condition')" :key="s.key"><button class="field" @click="emit('field', s.key)">{{ fieldName(s.key).field }}</button> <span class="muted">{{ fieldName(s.key).place }}</span></dd>
          </template>
          <template v-if="about?.when.length"><dt>Only when</dt><dd v-for="w in about.when" :key="w">{{ w }}</dd></template>
          <template v-for="f in about?.facts" :key="f.label"><dt>{{ f.label }}</dt><dd>{{ f.text }}</dd></template>
          <template v-if="relation.via.length"><dt>Read through</dt><dd>{{ relation.via.join(', ') }}</dd></template>
          <template v-if="found"><dt>Mapping</dt><dd>{{ found.mapping.name ?? found.mapping.id }}<span v-if="uses > 1" class="muted"> · used in {{ uses }} places</span></dd></template>
        </dl>
        <p v-if="relation.kind === 'unchanged'">The whole part is passed on as it is. No rule is written for its fields.</p>
        <ul v-if="notes.length" class="notes"><li v-for="n in notes" :key="n.message" :class="n.severity"><strong>{{ { error: 'Error', warning: 'Warning', accepted: 'Accepted', info: 'Note' }[n.severity] }}:</strong> {{ findingText(n, names) }}
          <template v-if="accepted">
            <form v-if="accepting === n.message" class="reason" @submit.prevent="give(n)" @keydown.esc.stop="accepting = undefined; focus()">
              <input v-model="reason" type="text" autocomplete="off" aria-label="Reason for accepting this warning" placeholder="Why this is right" /><button class="bordered" type="submit">Accept warning</button>
              <p v-if="wrong" class="wrong" role="alert">{{ wrong }}</p>
            </form>
            <button v-else-if="checkOf(n)" class="bordered" @click="start(n)">Accept…</button>
            <button v-else-if="entryOf(n)" class="bordered" @click="emit('unaccept', entryOf(n)!.index); focus()">No longer accept</button>
          </template>
        </li></ul>
        <details v-if="others.length" :open="fields" @toggle="fields = ($event.currentTarget as HTMLDetailsElement).open">
          <summary>{{ others.length }} more {{ others.length === 1 ? 'field' : 'fields' }} in this copy</summary>
          <ul class="choice"><li v-for="r in others" :key="r.id"><button @click="pick(r.id)">{{ r.sources[0] && `${fieldName(r.sources[0].key).field} → ` }}{{ fieldName(r.target).field }}</button></li></ul>
        </details>
        <template v-if="large && about">
          <template v-if="about.around.length"><h3>Inside</h3><p v-for="a in about.around" :key="a.id"><button v-if="outerOf(a.id)" class="field" title="Show the rule around this one" @click="emit('outer', outerOf(a.id)!)">{{ a.text }}</button><template v-else>{{ a.text }}</template></p></template>
          <template v-if="about.values.length"><h3>Named values</h3><dl><template v-for="v in about.values" :key="v.label"><dt>{{ v.label }}</dt><dd>{{ v.text }}</dd></template></dl></template>
          <h3>In the file</h3>
          <pre tabindex="0" role="region" aria-label="The operation in the file">{{ JSON.stringify(about.source, null, 2) }}</pre>
        </template>
        <div v-if="around" class="foot">
          <button v-if="!around.length" class="bordered" title="Use this rule only when a test is true" @click="emit('condition')">Only when…</button>
          <template v-for="(a, i) in around" :key="a.id">
            <button class="bordered" @click="emit('condition', a.id)">{{ i === around.length - 1 ? 'Change the condition' : 'Change the outer condition' }}</button>
            <button v-if="i === around.length - 1" class="bordered" @click="emit('uncondition', a.id)">Remove the condition…</button>
          </template>
          <button v-if="around.length && relation.kind !== 'use'" class="bordered" @click="emit('other')">Fill it in other cases</button>
        </div>
        <div v-if="removal" class="foot">
          <button v-if="unchangeable === ''" class="bordered" @click="emit('change')">Change this rule</button>
          <button v-if="'edit' in removal" class="bordered" @click="emit('remove')">{{ removal.what }}</button>
          <p v-else class="muted">{{ removal.refused }}</p>
          <p v-if="unchangeable && 'edit' in removal" class="muted">{{ unchangeable }}</p>
        </div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.card { position: absolute; z-index: 4; display: flex; flex-direction: column; --card: 400px; width: var(--card); max-width: calc(100% - 16px); background: var(--raised); border: 1px solid var(--control); border-radius: var(--radius-large); box-shadow: var(--shadow); }
.card.writing { --card: 460px; }
.card.large { inset: 10px; width: auto; max-width: none; }
header { display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--line); flex: none; }
h2 { flex: 1; font-size: var(--text-title); }
h3 { margin: 14px 0 4px; font-size: var(--text-body); font-weight: var(--strong); }
.back { transform: rotate(180deg); }
.content { padding: 10px 12px; overflow: auto; min-height: 0; overflow-wrap: anywhere; }
.large .content { flex: 1; }
.large .content > * { max-width: 900px; }
dl { display: grid; grid-template-columns: minmax(70px, max-content) 1fr; gap: 4px 12px; margin: 6px 0; align-items: baseline; }
dt { color: var(--muted); grid-column: 1; max-width: 130px; }
dd { margin: 0; grid-column: 2; }
.field { padding: 0 3px; margin-left: -3px; color: var(--accent); text-align: left; text-decoration: underline; }
ul, ol { list-style: none; margin: 0; padding: 0; }
.word { display: inline-block; }
.word::first-letter { text-transform: uppercase; }
.choice button { width: 100%; padding: 4px 8px; text-align: left; }
.choice { margin: 0 -8px; }
.foot { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); }
.reason { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.reason input { flex: 1; min-width: 120px; }
.reason .wrong { flex: 1 0 100%; color: var(--error); }
.notes button { margin-top: 4px; }
.reason button { margin-top: 0; }
.notes { margin: 8px 0; display: grid; gap: 4px; }
.error strong { color: var(--error); }
.warning strong { color: var(--warning); }
summary { cursor: pointer; padding: 4px 0; }
pre { margin: 0; padding: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); font: var(--text-small)/1.5 var(--code); overflow: auto; }
</style>
