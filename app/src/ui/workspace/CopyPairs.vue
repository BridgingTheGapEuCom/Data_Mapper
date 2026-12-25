<script setup lang="ts">
// What happens with each field of an object that is copied. Equal names are only proposed; the architect confirms them.
import { computed, nextTick, useId, useTemplateRef } from 'vue';
import type { CopyField, Pair } from '../../domain/ruleEdit';

const { sources, targets, name } = defineProps<{ sources: CopyField[]; targets: CopyField[]; /** The names of the fields on a path. */ name: (path: string[]) => string }>();
const pairs = defineModel<Pair[]>({ required: true });
const id = useId(), root = useTemplateRef('root'), OUT = '!', key = (p?: string[]) => p?.join('/') ?? '';
const source = (p: Pair) => sources.find(s => key(s.path) === key(p.source));
const used = computed(() => new Map(pairs.value.filter(p => p.target).map(p => [key(p.target), p])));
/** Free for this pair: no other pair and no other rule fills it. */
const free = (t: CopyField, p: Pair) => !t.taken && (used.value.get(key(t.path)) ?? p) === p;
const proposed = (p: Pair) => { const same = source(p)?.same, t = !p.target && !p.out && same ? targets.find(x => key(x.path) === key(same)) : undefined; return t && free(t, p) ? t : undefined; };
const open = computed(() => pairs.value.filter(p => !p.target && !p.out).length), waiting = computed(() => pairs.value.filter(proposed).length);
/** A target that is not one of the choices is shown too. */
const known = (p: Pair) => !p.target || targets.some(t => key(t.path) === key(p.target));
function choose(p: Pair, v: string) { p.out = v === OUT || undefined; p.target = v && v !== OUT ? v.split('/') : undefined; }
async function confirm(p: Pair) {
  const i = pairs.value.indexOf(p);
  p.target = proposed(p)!.path;
  await nextTick();
  // On to the next proposal, so that they can be confirmed one after the other.
  const next = pairs.value.findIndex((x, n) => n > i && proposed(x)), rows = root.value!.querySelectorAll('li');
  (next < 0 ? rows[i].querySelector('select') : rows[next].querySelector('button'))?.focus();
}
</script>
<template>
  <div class="pairs">
    <p class="muted" role="status">{{ used.size }} copied, {{ pairs.length - used.size - open }} left out, {{ open }} not decided.<template v-if="waiting">{{ ' ' }}{{ waiting }} {{ waiting === 1 ? 'has' : 'have' }} a target with the same name: confirm {{ waiting === 1 ? 'it' : 'each one' }}.</template></p>
    <ul ref="root">
      <li v-for="(p, i) in pairs" :key="i">
        <label :for="`${id}-${i}`">{{ source(p)?.label ?? name(p.source) }}<span v-if="source(p)?.sensitive" class="muted"> (sensitive)</span></label>
        <div class="to">
          <select :id="`${id}-${i}`" :value="p.out ? OUT : key(p.target)" @change="choose(p, ($event.target as HTMLSelectElement).value)">
            <option value="">Not decided</option><option v-if="p.source.length === 1" :value="OUT">Leave out on purpose</option>
            <option v-if="!known(p)" :value="key(p.target)">→ {{ name(p.target!) }}</option>
            <option v-for="t in targets" :key="key(t.path)" :value="key(t.path)" :disabled="!free(t, p)">→ {{ t.label }}, {{ t.detail }}</option>
          </select>
          <button v-if="proposed(p)" class="bordered" type="button" :aria-label="`Confirm ${source(p)!.label} to ${proposed(p)!.label}`" @click="confirm(p)">Confirm {{ proposed(p)!.label }}</button>
        </div>
      </li>
    </ul>
  </div>
</template>
<style scoped>
.pairs { grid-column: 1 / -1; min-width: 0; }
ul { display: grid; gap: 6px; margin: 8px 0 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 4px 10px; align-items: start; }
label { padding-top: 4px; overflow-wrap: anywhere; }
.to { display: grid; gap: 4px; justify-items: start; min-width: 0; }
select { width: 100%; min-width: 0; }
.to button { max-width: 100%; white-space: normal; text-align: left; overflow-wrap: anywhere; }
</style>
