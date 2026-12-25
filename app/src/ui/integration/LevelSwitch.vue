<script setup lang="ts">
// The two levels of detail of an integration. Both have the switch at the same place in their bar.
import { useId } from 'vue';
const level = defineModel<'overview' | 'details'>({ required: true });
const name = useId(), levels = [{ value: 'overview', label: 'Overview', title: 'Show the systems and the calls between them' }, { value: 'details', label: 'Details', title: 'Show the messages of every call, with their fields and mappings' }] as const;
</script>
<template>
  <fieldset class="modes">
    <legend class="hidden">View</legend>
    <span aria-hidden="true" class="muted">View</span>
    <label v-for="l in levels" :key="l.value" :title="l.title" :class="{ on: level === l.value }"><input class="hidden" type="radio" :name :value="l.value" :checked="level === l.value" @change="level = l.value" />{{ l.label }}</label>
  </fieldset>
</template>
