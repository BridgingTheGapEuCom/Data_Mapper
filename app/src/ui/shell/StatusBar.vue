<script setup lang="ts">
import { computed } from 'vue';
import { states, type Severity, type State } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { useSession } from '../session';
const session = useSession();
const result = computed(() => session.active.value && session.resultOf(session.active.value));
const count = (s: Severity) => result.value?.findings.filter(f => f.severity === s).length ?? 0;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const progress = computed(() => (Object.keys(states) as State[]).filter(s => result.value?.progress?.[s]).map(s => `${result.value!.progress![s]} ${states[s]}`).join(', '));
</script>
<template>
  <footer>
    <button v-if="result" :aria-expanded="session.layout.problems" title="Show or hide the problems" @click="session.layout.problems = !session.layout.problems">
      <span :class="{ error: count('error') }">{{ many(count('error'), 'error') }}</span>
      <span :class="{ warning: count('warning') }">{{ many(count('warning'), 'warning') }}</span>
      <span v-if="count('accepted')">{{ count('accepted') }} accepted</span>
      <span>{{ many(count('info'), 'note') }}</span>
    </button>
    <span v-if="result" class="cut">{{ progress }}</span>
    <span class="path cut">{{ session.active.value?.path }}</span>
    <span v-if="session.folder.value">{{ session.folder.value.write ? session.unsaved.value.length ? 'Not saved' : 'Saved' : session.unsaved.value.length ? 'Changes cannot be saved here' : 'Cannot be saved here' }}</span>
  </footer>
</template>
<style scoped>
footer { display: flex; align-items: center; gap: 14px; padding: 0 var(--edge); height: 24px; flex: none; font-size: var(--text-small); color: var(--muted); background: var(--chrome); border-top: 1px solid var(--line); white-space: nowrap; }
button { display: flex; gap: 14px; min-height: 22px; color: inherit; padding: 0 6px; margin-left: -6px; }
.error { color: var(--error); font-weight: var(--strong); }
.warning { color: var(--warning); font-weight: var(--strong); }
.path { margin-left: auto; }
</style>
