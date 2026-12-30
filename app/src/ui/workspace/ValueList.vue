<script setup lang="ts">
// The named values of a mapping and of its loops: what each of them is, and what reads it.
import { useId } from 'vue';
import type { ValueGroup } from '../../domain/valueEdit';

const { groups } = defineProps<{ groups: ValueGroup[] }>();
const emit = defineEmits<{ edit: [group: ValueGroup, name?: string]; remove: [group: ValueGroup, name: string] }>();
const id = useId(), several = new Set(groups.map(g => g.mapping)).size > 1;
</script>
<template>
  <p class="muted">A named value is worked out once. Every rule in its mapping or loop can then read it by its name.</p>
  <section v-for="(g, i) in groups" :key="`${g.key} ${g.loop} ${g.row}`" :aria-labelledby="`${id}-${i}`">
    <h3 :id="`${id}-${i}`"><template v-if="several">{{ g.mapping }}: </template>{{ g.title }}</h3>
    <ul v-if="g.values.length">
      <li v-for="v in g.values" :key="v.name">
        <strong>{{ v.name }}</strong>
        <p v-if="v.about">{{ v.about }}</p>
        <p>{{ v.text }}</p>
        <p class="muted">{{ v.uses.length ? `Used by ${v.uses.join(', ')}` : 'Not used yet' }}</p>
        <p v-if="v.fixed" class="muted">{{ v.fixed }}</p>
        <div v-if="!g.locked" class="buttons">
          <button v-if="!v.fixed" class="bordered" :aria-label="`Change ${v.name}`" @click="emit('edit', g, v.name)">Change</button>
          <button v-if="!v.uses.length" class="bordered" :aria-label="`Remove ${v.name}`" @click="emit('remove', g, v.name)">Remove</button>
        </div>
      </li>
    </ul>
    <button v-if="!g.locked" class="bordered" :aria-describedby="`${id}-${i}`" @click="emit('edit', g)">New named value</button>
  </section>
</template>
<style scoped>
section { margin-top: 14px; }
h3 { margin: 0 0 6px; font-size: var(--text-body); font-weight: var(--strong); }
ul { display: grid; gap: 10px; margin: 0 0 10px; padding: 0; list-style: none; }
li { padding-left: 10px; border-left: 2px solid var(--line); }
.buttons { display: flex; gap: 8px; margin-top: 4px; }
</style>
