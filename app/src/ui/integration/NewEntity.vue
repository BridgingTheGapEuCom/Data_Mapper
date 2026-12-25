<script setup lang="ts">
// A new system, or a new interface of a system.
import { onMounted, reactive, ref, useTemplateRef } from 'vue';
import { PROTOCOLS } from '../../domain/integrationEdit';

const { system, add } = defineProps<{ /** The system that gets the interface; without it, this is a new system. */ system?: string; /** Returns what is wrong, if it cannot be added. */ add: (name: string, protocol: string) => Promise<string | undefined> }>();
const emit = defineEmits<{ cancel: [] }>();
const first = useTemplateRef('first'), problem = ref(''), form = reactive({ name: '', protocol: '' });
onMounted(() => first.value!.focus());
async function submit() {
  problem.value = await add(form.name, form.protocol) ?? '';
  if (problem.value) first.value?.focus();
}
</script>
<template>
  <section class="new" :aria-label="system === undefined ? 'New system' : 'New interface'">
    <header><h2>{{ system === undefined ? 'New system' : 'New interface' }}</h2><p class="muted cut">{{ system === undefined ? 'An application or platform that takes part' : `Offered by ${system}` }}</p></header>
    <form @submit.prevent="submit" @keydown.esc="emit('cancel')">
      <label for="entity-name">Name</label><input id="entity-name" ref="first" v-model="form.name" type="text" autocomplete="off" spellcheck="false" :aria-invalid="!!problem || undefined" :aria-describedby="problem ? 'entity-problem' : undefined" />
      <p v-if="problem" id="entity-problem" class="wrong" role="alert">{{ problem }}</p>
      <template v-if="system !== undefined">
        <label for="entity-protocol">Protocol</label><input id="entity-protocol" v-model="form.protocol" type="text" list="entity-protocols" autocomplete="off" spellcheck="false" />
        <datalist id="entity-protocols"><option v-for="p in PROTOCOLS" :key="p" :value="p" /></datalist>
      </template>
      <div class="buttons"><button class="bordered" type="submit">{{ system === undefined ? 'Add this system' : 'Add this interface' }}</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
    </form>
  </section>
</template>
<style scoped>
.new { display: flex; flex-direction: column; height: 100%; background: var(--panel); }
header { padding: 6px var(--edge); border-bottom: 1px solid var(--line); }
h2 { font-size: var(--text-title); }
header p { font-size: var(--text-small); }
form { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 6px 10px; align-items: center; align-content: start; flex: 1; overflow: auto; padding: 10px var(--edge); }
label { color: var(--muted); }
.wrong, .buttons { grid-column: 1 / -1; }
.wrong { color: var(--error); }
.buttons { display: flex; gap: 8px; margin-top: 6px; }
</style>
