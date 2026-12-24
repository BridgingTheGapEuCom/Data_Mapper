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
    <template v-if="result">
      <span :class="{ error: count('error') }">{{ many(count('error'), 'error') }}</span>
      <span :class="{ warning: count('warning') }">{{ many(count('warning'), 'warning') }}</span>
      <span v-if="count('accepted')">{{ count('accepted') }} accepted</span>
      <span>{{ many(count('info'), 'note') }}</span>
      <span class="cut">{{ progress }}</span>
    </template>
    <span class="path cut">{{ session.active.value?.path }}</span>
    <span v-if="session.folder.value">Read-only</span>
  </footer>
</template>
<style scoped>
footer { display: flex; align-items: center; gap: 14px; padding: 0 10px; height: 24px; flex: none; font-size: 12px; color: var(--muted); background: var(--panel); border-top: 1px solid var(--line); white-space: nowrap; }
.error { color: var(--error); font-weight: 600; }
.warning { color: var(--warning); font-weight: 600; }
.path { margin-left: auto; }
</style>
