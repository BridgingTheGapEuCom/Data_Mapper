<script setup lang="ts">
// Who gets a change of a shared part of an XSD: its uses over all steps, the types that are made from it, the messages
// that can contain it, and the rules that compare its values. What nobody can know from the files is always said.
import type { XsdReach } from '../../domain/convert/xsdReach';
import Icon from '../Icon.vue';

const { reach, several } = defineProps<{ reach: XsdReach; /** The original has more than one file. */ several?: boolean }>();
const emit = defineEmits<{ show: [file: string, line?: number] }>(), MANY = 200;
const count = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
/** The file is only said if it is another one than the part itself is in. */
const line = (x: { file: string; line: number }) => x.file === reach.part.file ? `line ${x.line}` : `${x.file}, line ${x.line}`;
const more = (n: number) => `and ${(n - MANY).toLocaleString('en')} more`;
</script>
<template>
  <div class="part">
    <p><strong>{{ reach.part.name }}</strong>, <button class="link" @click="emit('show', reach.part.file, reach.part.line)">{{ reach.part.file }}, line {{ reach.part.line }}</button></p>
    <p v-if="reach.counts">This file has no namespace of its own. It counts for {{ reach.counts.length }} namespaces, and the change counts for each of them: {{ reach.counts.map(c => c || 'no namespace').join(', ') }}.</p>
    <ul v-if="reach.named.length" aria-label="What the new name means"><li v-for="t in reach.named" :key="t">{{ t }}.</li></ul>
    <p v-if="!reach.uses.length">Nothing in the {{ several ? 'files' : 'file' }} uses it by its name.</p>
    <details v-else :open="reach.uses.length <= 20 || undefined"><summary><Icon name="chevron" />{{ count(reach.uses.length, 'use') }} in the {{ several ? 'files' : 'file' }}</summary>
      <ul :aria-label="`Uses of ${reach.part.name}`"><li v-for="(u, i) in reach.uses.slice(0, MANY)" :key="i">{{ u.name }} {{ u.how }}<template v-if="u.over">, over {{ u.over }}</template>, <button class="link" @click="emit('show', u.file, u.line)">{{ line(u) }}</button><strong v-if="!u.shown" class="warning">, was not imported</strong></li><li v-if="reach.uses.length > MANY" class="muted">{{ more(reach.uses.length) }}</li></ul>
    </details>
    <template v-if="reach.derived.length"><p>Types that are made from it, and get the change too:</p>
      <ul :aria-label="`Types made from ${reach.part.name}`"><li v-for="(u, i) in reach.derived.slice(0, MANY)" :key="i">{{ u.name }} {{ u.how }}, <button class="link" @click="emit('show', u.file, u.line)">{{ line(u) }}</button></li><li v-if="reach.derived.length > MANY" class="muted">{{ more(reach.derived.length) }}</li></ul></template>
    <p v-if="!reach.roots.length">No message of {{ several ? 'these files' : 'this file' }} contains it for certain.</p>
    <details v-else :open="reach.roots.length <= 20 || undefined"><summary><Icon name="chevron" />{{ count(reach.roots.length, 'kind of message', 'kinds of messages') }} can contain it</summary>
      <ul :aria-label="`Messages with ${reach.part.name}`"><li v-for="r in reach.roots.slice(0, MANY)" :key="`${r.file} ${r.line}`">Messages that start with "{{ r.name }}", <button class="link" @click="emit('show', r.file, r.line)">{{ line(r) }}</button><span v-if="!r.shown" class="muted">, was not imported</span></li><li v-if="reach.roots.length > MANY" class="muted">{{ more(reach.roots.length) }}</li></ul>
    </details>
    <template v-if="reach.perhaps.length"><p>These can contain it only if a message names another type with "xsi:type":</p>
      <ul :aria-label="`Messages that perhaps have ${reach.part.name}`"><li v-for="r in reach.perhaps.slice(0, MANY)" :key="`${r.file} ${r.line}`">Messages that start with "{{ r.name }}", <button class="link" @click="emit('show', r.file, r.line)">{{ line(r) }}</button></li><li v-if="reach.perhaps.length > MANY" class="muted">{{ more(reach.perhaps.length) }}</li></ul></template>
    <template v-if="reach.rules.length"><p class="warning">Rules that compare values and have to do with it:</p>
      <ul :aria-label="`Rules about ${reach.part.name}`"><li v-for="r in reach.rules.slice(0, MANY)" :key="`${r.file} ${r.line}`">The {{ r.what }} "{{ r.name }}", <button class="link" @click="emit('show', r.file, r.line)">{{ line(r) }}</button>: {{ r.text }}.</li><li v-if="reach.rules.length > MANY" class="muted">{{ more(reach.rules.length) }}</li></ul></template>
    <p v-if="reach.single">{{ reach.single }}<template v-if="!/[.…]$/.test(reach.single)">.</template></p>
  </div>
</template>
<style scoped>
@import './report.css';
.part { margin-bottom: 6px; }
.warning { color: var(--warning); }
</style>
