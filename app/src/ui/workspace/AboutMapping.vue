<script setup lang="ts">
// What a mapping says about itself, what it reads, and what its file is. Each property is written when it is left.
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue';
import type { Bound, InputInfo } from '../../domain/inputEdit';
import type { MappingInfo } from '../../domain/mappingEdit';
import PropertyInput, { type Input, type Option } from '../properties/PropertyInput.vue';
import { useLocked } from '../session';
import InputList, { type InputChange } from './InputList.vue';

export type MappingChange = { set: 'name' | 'description'; value: string } | { schema: string; to: string } | { file: 'name' | 'version'; value: string } | { remove: true };
export interface MappingCard {
  about: MappingInfo; inputs: InputInfo[]; definitions: Option[];
  /** Both return what is wrong, if it cannot be done. */ changeInput: (c: InputChange) => Promise<string | undefined>; change: (c: MappingChange) => Promise<string | undefined>;
  show: (use: Bound) => void;
}
const { about, inputs, definitions, changeInput, change, show } = defineProps<MappingCard>();
const id = useId(), locked = useLocked(), root = useTemplateRef('root'), problem = ref('');
const text = (value: string, c: (value: string) => MappingChange, more: Partial<Input> = {}): Input => ({ value, ...more, commit: v => change(c(v)) });
const schemas = computed(() => about.schemas.map(s => ({ ...s, input: s.versions.length > 1 ? text(s.now, to => ({ schema: s.document, to }), { options: s.versions.map(v => ({ value: v.path, label: v.label })) }) : undefined })));
const others = computed(() => about.file.others ? `with ${about.file.others} more ${about.file.others === 1 ? 'mapping' : 'mappings'}` : 'with only this mapping');
async function remove() {
  problem.value = await change({ remove: true }) ?? '';
  await nextTick();
  if (root.value && document.activeElement === document.body) root.value.querySelector<HTMLElement>('.remove')?.focus();
}
</script>
<template>
  <div ref="root">
    <dl>
      <PropertyInput label="Name" :input="text(about.name, value => ({ set: 'name', value }))" />
      <PropertyInput label="Description" :input="text(about.description, value => ({ set: 'description', value }), { lines: true })" />
      <dt>Fills</dt><dd>{{ about.fills }} <span class="muted">{{ about.of }}</span></dd>
    </dl>
    <section :aria-labelledby="`${id}-inputs`">
      <h3 :id="`${id}-inputs`">Inputs</h3>
      <InputList :inputs :definitions :change="changeInput" />
    </section>
    <section :aria-labelledby="`${id}-schemas`">
      <h3 :id="`${id}-schemas`">Schema versions</h3>
      <dl>
        <template v-for="s in schemas" :key="s.document">
          <PropertyInput v-if="s.input" :label="s.name" :input="s.input" />
          <template v-else><dt>{{ s.name }}</dt><dd>{{ s.versions[0].label }}<span v-if="s.now" class="muted">, the only version</span></dd></template>
        </template>
      </dl>
    </section>
    <section :aria-labelledby="`${id}-file`">
      <h3 :id="`${id}-file`">Mapping file</h3>
      <p>{{ about.file.path }} <span class="muted">{{ others }}</span></p>
      <dl>
        <PropertyInput label="File name" :input="text(about.file.name, value => ({ file: 'name', value }))" />
        <PropertyInput label="File version" :input="text(about.file.version, value => ({ file: 'version', value }))" />
      </dl>
    </section>
    <div class="foot">
      <template v-if="about.uses.length && !locked">
        <p class="muted">This mapping cannot be removed while it is used:</p>
        <ul><li v-for="(u, i) in about.uses" :key="i"><button class="link" @click="show(u)">{{ u.label }}</button></li></ul>
      </template>
      <button v-else-if="!locked" class="bordered remove" @click="remove">Remove this mapping</button>
      <p v-if="problem" class="wrong" role="alert">{{ problem }}</p>
    </div>
  </div>
</template>
<style scoped>
dl { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; margin: 0; }
dl > dt { color: var(--muted); overflow-wrap: anywhere; }
dl > dd { margin: 0; min-width: 0; }
section { margin-top: 16px; }
h3 { margin: 0 0 6px; font-size: var(--text-body); font-weight: var(--strong); }
section > p { margin-bottom: 8px; overflow-wrap: anywhere; }
ul { margin: 4px 0 0; padding: 0; list-style: none; }
.link { padding: 2px 0; color: var(--accent); text-align: left; text-decoration: underline; }
.foot { margin-top: 16px; padding-top: 10px; border-top: 1px solid var(--line); }
.wrong { margin-top: 6px; color: var(--error); }
</style>
