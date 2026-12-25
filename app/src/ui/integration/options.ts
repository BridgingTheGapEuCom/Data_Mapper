import { describe, type IntegrationEditor } from '../../domain/integrationEdit';
import type { Of } from '../../domain/integration';
import { callKey } from '../../domain/integration';
import type { Option } from '../properties/PropertyInput.vue';

/** Every interface, under the system that offers it. The value is its key. */
export const interfaceOptions = (editor: IntegrationEditor): Option[] => editor.model.doc.systems.flatMap(s => (s.interfaces ?? []).map(i => ({ value: `${s.id}/${i.id}`, label: i.name, group: s.name })));
/** The starting system, and every call during which this one, or a new one, can be made. */
export function callerOptions(editor: IntegrationEditor, of?: Of<'call'>): Option[] {
  const { model } = editor, starter = model.doc.systems.find(s => model.starts(s));
  return [{ value: '', label: `${starter?.name ?? 'The starting system'}, which starts the integration` }, ...editor.callersFor(of).map(c => ({ value: callKey(c.id), label: `${c.systemName}, during ${describe(c)}` }))];
}
/** Every reusable definition, under its schema. */
export function schemaOptions(editor: IntegrationEditor): Option[] {
  const all = editor.schemaChoices(), title = (s: typeof all[number]) => `${s.doc.name ?? s.doc.id} ${s.doc.version}`;
  return all.flatMap(s => s.doc.definitions.filter(d => d.name).map(d => ({
    value: schemaValue(s.path, d.id), label: d.name!,
    group: `${title(s)}${all.some(x => x !== s && title(x) === title(s)) ? `, ${s.path}` : ''}${s.listed ? '' : ' (not used here yet)'}`,
  })));
}
export const schemaValue = (path: string, definition: string) => `${path}#${definition}`;
