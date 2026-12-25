import { describe, type IntegrationEditor } from '../../domain/integrationEdit';
import { assignmentKey, callKey, type Of, type Origin } from '../../domain/integration';
import { words } from '../../domain/change';
import type { Typed } from '../../domain/create';
import type { BmdlDocument, Mapping, PartRef, UdmDocument } from '../../domain/formats';
import { fileName } from '../../domain/project';
import type { Option } from '../properties/PropertyInput.vue';

/** Every interface, under the system that offers it. The value is its key. */
export const interfaceOptions = (editor: IntegrationEditor): Option[] => editor.model.doc.systems.flatMap(s => (s.interfaces ?? []).map(i => ({ value: `${s.id}/${i.id}`, label: i.name, group: s.name })));
/** The starting system, and every call during which this one, or a new one, can be made. */
export function callerOptions(editor: IntegrationEditor, of?: Of<'call'>): Option[] {
  const { model } = editor, starter = model.doc.systems.find(s => model.starts(s));
  return [{ value: '', label: `${starter?.name ?? 'The starting system'}, which starts the integration` }, ...editor.callersFor(of).map(c => ({ value: callKey(c.id), label: `${c.systemName}, during ${describe(c)}` }))];
}
/** Every reusable definition, under its schema. */
export const schemaOptions = (editor: IntegrationEditor) => definitionOptions(editor.schemaChoices());
export function definitionOptions(all: { path: string; doc: UdmDocument; listed?: boolean }[]): Option[] {
  const title = (s: typeof all[number]) => `${s.doc.name ?? s.doc.id} ${s.doc.version}`;
  return all.flatMap(s => s.doc.definitions.filter(d => d.name).map(d => ({
    value: schemaValue(s.path, d.id), label: d.name!,
    group: `${title(s)}${all.some(x => x !== s && title(x) === title(s)) ? `, ${s.path}` : ''}${s.listed === false ? ' (not used here yet)' : ''}`,
  })));
}
export const schemaValue = (path: string, definition: string) => `${path}#${definition}`;
export const typedOf = (value: string): Typed | undefined => { const i = value.lastIndexOf('#'); return i < 0 ? undefined : { path: value.slice(0, i), definition: value.slice(i + 1) }; };
/** A definition as a first name for an input. */
export const inputName = (definition = '') => { const [a = '', ...more] = words(definition).split('_'); return a + more.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(''); };
/** The mapping files that a new mapping can be added to. */
export const fileOptions = (files: { path: string; doc: BmdlDocument }[]): Option[] => files.map(f => ({ value: f.path, label: `${f.doc.name ?? fileName(f.path)}, ${f.path}` }));

/** Every mapping, under its file, with what it reads and fills. */
export function mappingOptions(editor: IntegrationEditor, definition: (path: string, mapping: Mapping, id: string) => string): Option[] {
  const all = editor.mappingChoices(), title = (f: typeof all[number]) => `${f.doc.name ?? fileName(f.path)} ${f.doc.version}`;
  return all.flatMap(f => f.doc.mappings.map(m => ({
    value: schemaValue(f.path, m.id), label: `${m.name ?? m.id} (${m.inputs.map(i => i.name).join(', ') || 'no inputs'} → ${definition(f.path, m, m.output.definition)})`,
    group: `${title(f)}${all.some(x => x !== f && title(x) === title(f)) ? `, ${f.path}` : ''}${f.listed ? '' : ' (not used here yet)'}`,
  })));
}
/** Every message part that something can come from, under its call. One that is not available there is still shown. */
export function originOptions(editor: IntegrationEditor, origins: Origin[], definition: (id?: string) => string, now?: PartRef): Option[] {
  return [
    ...now && !origins.some(o => o.key === assignmentKey(now)) ? [{ value: assignmentKey(now), label: `${editor.originText(now)} (not available here)` }] : [],
    ...origins.map(o => ({ value: o.key, label: `${o.label}, ${definition(o.part.schema?.definition)}`, group: describe(o.use) })),
  ];
}
