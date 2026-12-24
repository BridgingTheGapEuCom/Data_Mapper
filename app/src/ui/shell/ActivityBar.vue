<script setup lang="ts">
import Icon from '../Icon.vue';
import { useSession, type Kind } from '../session';
const { sidebar } = useSession().layout;
const lists: { kind: Kind; label: string }[] = [{ kind: 'integration', label: 'Integrations' }, { kind: 'mapping', label: 'Mappings' }, { kind: 'schema', label: 'Schemas' }, { kind: 'payload', label: 'Example payloads' }];
const shown = (k: Kind) => sidebar.open && sidebar.list === k;
function choose(k: Kind) {
  const close = shown(k);
  Object.assign(sidebar, { list: k, open: !close });
}
</script>
<template>
  <nav aria-label="Project">
    <button v-for="l in lists" :key="l.kind" class="icon" :class="{ on: shown(l.kind) }" :aria-label="l.label" :title="l.label" :aria-expanded="shown(l.kind)" @click="choose(l.kind)"><Icon :name="l.kind" /></button>
  </nav>
</template>
<style scoped>
nav { display: flex; flex-direction: column; gap: 4px; padding: 6px; width: 46px; flex: none; border-right: 1px solid var(--line); background: var(--panel); }
button.icon { width: 34px; height: 34px; color: var(--muted); }
.on { color: var(--text) !important; background: var(--selected); box-shadow: inset 2px 0 var(--accent); }
svg { width: 20px; height: 20px; }
</style>
