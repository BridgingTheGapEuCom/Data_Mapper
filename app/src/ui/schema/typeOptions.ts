import type { UdmDocument } from '../../domain/formats';
import type { Base } from '../../domain/schemaEdit';
import type { Option } from '../properties/PropertyInput.vue';

export const BUILTINS = ['string', 'integer', 'decimal', 'float', 'boolean', 'date', 'time', 'dateTime', 'binary', 'any'];
export const baseValue = (b?: Base) => !b ? '' : 'builtin' in b ? `builtin:${b.builtin}` : 'definition' in b ? `definition:${b.definition}` : 'union' in b ? 'union' : 'object';
export function baseOf(value: string): Base {
  const i = value.indexOf(':'), kind = value.slice(0, i), rest = value.slice(i + 1);
  return kind === 'builtin' ? { builtin: rest } : kind === 'definition' ? { definition: rest } : value === 'union' ? { union: true } : { object: true };
}
/** The types that can be chosen, and the current one when it is not one of them. */
export function typeOptions(doc: UdmDocument, now?: Base, which: { object?: boolean; reusable?: boolean } = { object: true, reusable: true }): Option[] {
  const all: Option[] = [
    ...BUILTINS.map(b => ({ value: `builtin:${b}`, label: b, group: 'Simple types' })),
    ...which.object ? [{ value: 'object', label: 'object with its own fields', group: 'Objects' }] : [],
    { value: 'union', label: 'one of several kinds', group: 'Several kinds' },
    ...which.reusable ? doc.definitions.filter(d => d.name).map(d => ({ value: `definition:${d.id}`, label: d.name!, group: 'Reusable definitions' })) : [],
  ];
  const value = baseValue(now);
  return all.some(o => o.value === value) ? all : [{ value, label: !now ? 'No type' : 'builtin' in now ? `${now.builtin} (not known)` : 'definition' in now ? 'A definition that is not in this schema' : 'union' in now ? 'one of several kinds' : 'object' }, ...all];
}
/** An attribute or a text is only for XML. A role that is not known stays as it is until another one is chosen. */
export const roles: Record<string, string> = { property: 'Property (JSON field)', element: 'Element (XML)', attribute: 'Attribute (XML)', text: 'Text of an XML element' };
export const roleOptions = (now?: string): Option[] => [...now && now in roles ? [] : [{ value: now ?? '', label: now ? `${now} (not supported)` : 'Not stated' }], ...Object.entries(roles).map(([value, label]) => ({ value, label }))];
