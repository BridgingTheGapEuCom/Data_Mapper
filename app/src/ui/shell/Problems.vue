<script setup lang="ts">
import { computed } from 'vue';
import { states, type Finding, type State } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { locate } from '../../domain/connections';
import { findingText } from '../../domain/describe';
import { columns } from '../../domain/workspace';
import Icon from '../Icon.vue';
import { useSession } from '../session';

const session = useSession();
const doc = computed(() => session.active.value), result = computed(() => doc.value && session.resultOf(doc.value));
const words = { error: 'Error', warning: 'Warning', accepted: 'Accepted', info: 'Note' }, order = Object.keys(words);
const names = computed(() => doc.value ? session.namesOf(doc.value) : new Map<string, string>());
const list = computed(() => {
  if (!doc.value || !result.value) return [];
  const schema = session.schemaOf(doc.value), relations = session.relationsOfDoc(doc.value), parts = columns(session.workspaceOf(doc.value) ?? { layers: [] }, []).flatMap(c => Object.keys(c.parts));
  return result.value.findings.toSorted((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity))
    .map(finding => ({ finding, text: findingText(finding, names.value), where: [finding.at.mapping, finding.at.call ?? finding.at.interface].filter(x => x !== undefined).map(id => (names.value.get(id) ?? id).replaceAll('"', '')).join(', '), found: Boolean(schema ? schema.own(finding.at.id ?? '') : finding.at.interface || locate(finding, relations, parts)?.key) }));
});
const progress = computed(() => (Object.keys(states) as State[]).filter(s => result.value?.progress?.[s]).map(s => ({ n: result.value!.progress![s], text: states[s] })));
const go = (finding: Finding) => { session.wanted.value = { doc: doc.value!.id, finding }; };
</script>
<template>
  <section id="problems" aria-label="Problems">
    <header>
      <h2>Problems</h2>
      <p v-if="progress.length" class="muted cut">{{ doc?.kind === 'integration' ? 'Message parts' : 'Target fields' }}: <template v-for="(p, i) in progress" :key="p.text">{{ i ? ', ' : '' }}{{ p.n }} {{ p.text }}</template></p>
      <button class="icon" aria-label="Close the problems" title="Close" @click="session.layout.problems = false"><Icon name="close" /></button>
    </header>
    <ul v-if="list.length" tabindex="0" aria-label="Problems of this document">
      <li v-for="x in list" :key="x.finding.message">
        <component :is="x.found ? 'button' : 'div'" class="item" @click="x.found && go(x.finding)">
          <strong :class="x.finding.severity">{{ words[x.finding.severity] }}</strong> <span class="text">{{ x.text }}</span> <span class="muted">{{ x.where }}</span>
        </component>
      </li>
    </ul>
    <p v-else class="none muted">{{ result ? 'No problems' : 'Only integrations, mappings and schemas are checked.' }}</p>
  </section>
</template>
<style scoped>
section { display: flex; flex-direction: column; height: 210px; flex: none; border-top: 1px solid var(--line); background: var(--bg); }
header { display: flex; align-items: center; gap: 14px; min-height: 28px; padding: 0 6px 0 var(--edge); background: var(--panel); border-bottom: 1px solid var(--line); }
header p { flex: 1; }
header button { margin-left: auto; }
ul { list-style: none; overflow: auto; flex: 1; }
.item { display: flex; gap: 10px; width: 100%; padding: 3px var(--edge); text-align: left; border-radius: 0; min-height: 26px; }
strong { width: 66px; flex: none; }
.text { flex: 1; }
.error { color: var(--error); }
.warning { color: var(--warning); }
.accepted, .info { color: var(--muted); }
.none { padding: var(--edge); }
</style>
