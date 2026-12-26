import { objectOf, partsOf } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { choicesOf, type DefinitionRef, type Element, type ObjectType, type Type, type Union } from './formats';
import { ruleMark, rulesFor } from './rules';
import type { Schemas } from './project';

/** A row of a tree. Children are made only when they are needed, so a definition may contain itself. */
export interface TreeNode {
  /** Unique in its tree and stable between sessions. For a field: its element IDs, after the ID of the part. */
  key: string;
  kind: 'section' | 'part' | 'field' | 'definition' | 'group' | 'file';
  label: string;
  /** Short text at the end of the row, such as the type. */
  detail?: string;
  /** More text for screen readers and the tooltip. */
  notes?: string[];
  badges?: Badge[];
  /** When the field is there, by the value of another one, very short. The notes say it in words. */
  rule?: string;
  children?: () => TreeNode[];
  /** Element IDs from the part or definition to this field. */
  path?: string[];
  /** Definitions this node is inside of, to notice one that contains itself. */
  inside?: string[];
}

/** What a tree needs to let its rows be dragged onto each other. "over" says whether this row takes the one that is dragged. */
export interface Drag { can: (node: TreeNode) => boolean; start: (node: TreeNode) => void; over: (node: TreeNode) => boolean; drop: (node: TreeNode) => void; end: () => void }

export type Badge = 'required' | 'sensitive' | 'attribute' | 'text' | 'oneOf' | 'anyOf' | 'entries';

const badgeText: Record<Badge, string> = {
  required: 'required', sensitive: 'sensitive', attribute: 'XML attribute', text: 'text of the XML element', oneOf: 'one of several options', anyOf: 'one or more of several options', entries: 'properties with names that are not known before'
};

interface Shape { label: string; object?: ObjectType; inside: string[] }

/** "string or list", and for more than three kinds only how many there are. */
export function kindsText({ kind, options }: Union): string {
  if (!Array.isArray(options)) return 'unknown';
  const names = options.map(o => o?.name), more = kind === 'anyOf';
  return names.length > 3 ? `${more ? 'one or more' : 'one'} of ${names.length} kinds` : names.join(more ? ' and/or ' : ' or ');
}
/** What a type is once its references are followed: the text to show, and the fields inside it, also those of list items. */
export function shape(type: Type | undefined, schemas: Schemas, inside: string[] = [], followed: string[] = []): Shape {
  if (!type) return { label: 'unknown', inside };
  if ('builtin' in type) return { label: type.builtin, inside };
  if ('object' in type) return { label: 'object', object: type.object, inside };
  if ('union' in type) return { label: kindsText(type.union), object: objectOf<ObjectType>(type), inside };
  if ('array' in type) {
    const item = shape(type.array.items, schemas, inside, followed), several = item.object?.union !== undefined && !item.label.startsWith('list of '), nulls = type.array.nullableItems === true;
    return { ...item, label: `list of ${several || nulls ? `(${item.label}${nulls ? ' or null' : ''})` : item.label}` };
  }
  // A file that is not finished can have a type that says nothing.
  const definition = schemas.definition(type.ref?.definition);
  // A reference that leads back to itself without an object in between has no type.
  if (!definition || followed.includes(definition.id)) return { label: 'unknown', inside };
  return shape(definition.type, schemas, [...inside, definition.id], [...followed, definition.id]);
}

export function fields(type: Type | undefined, schemas: Schemas, key: string, path: string[] = [], inside: string[] = []): TreeNode[] {
  const { object, inside: within } = shape(type, schemas, inside);
  return partsOf(object).map(e => field(e, object!, schemas, key, path, within));
}

/** The name or the value of dynamic entries. It is not a field that a message has by this name. */
export const isPart = (e: Element) => e.role === 'entryKey' || e.role === 'entryValue';
/** "any name → string" */
export function entriesText(e: Element, text: (t: Type) => string): string {
  const value = 'array' in e.type && 'object' in e.type.array.items ? e.type.array.items.object.elements.find(x => x.role === 'entryValue') : undefined;
  return `any name → ${value ? text(value.type) : 'unknown'}`;
}

/** What the definitions behind a type say about its value, in words: only what a person has to know when it is connected. */
export function limitsText(type: Type | undefined, schemas: Schemas): string[] {
  const all = new Map<string, unknown>(), seen = new Set<string>();
  let t = type, words: string | undefined, unique = false;
  for (;;) {
    if (t && 'array' in t) { unique ||= t.array.uniqueItems === true; t = t.array.items; continue; }
    const d = t && 'ref' in t ? schemas.definition(t.ref?.definition) : undefined;
    if (!d || seen.has(d.id)) break;
    seen.add(d.id);
    words ??= d.description;
    // Of two limits of the same kind, the nearest one is shown. The checker works with all of them.
    for (const c of Array.isArray(d.constraints) ? d.constraints : []) if (!all.has(c.kind)) all.set(c.kind, c.value);
    t = d.type;
  }
  const get = (k: string) => all.get(k), say = (k: string, text: (v: string) => string) => get(k) === undefined ? [] : [text(String(get(k)))];
  return [
    ...say('format', v => `format ${v}`), ...say('minLength', v => `at least ${v} characters`), ...say('maxLength', v => `at most ${v} characters`),
    ...say('minimum', v => `at least ${v}`), ...say('exclusiveMinimum', v => `more than ${v}`), ...say('maximum', v => `at most ${v}`), ...say('exclusiveMaximum', v => `less than ${v}`),
    ...say('fractionDigits', v => `at most ${v} digits after the point`), ...say('totalDigits', v => `at most ${v} digits in all`),
    ...unique ? ['no entry is there twice'] : [], ...words ? [words] : [],
  ];
}
const accessText: Record<string, string> = { readOnly: 'only in responses', writeOnly: 'only in requests' };

function field(e: Element, parent: ObjectType, schemas: Schemas, key: string, path: string[], inside: string[]): TreeNode {
  const s = shape(e.type, schemas, inside), dynamic = e.role === 'entries', here = [...path, e.id];
  const kinds = parent.union !== undefined, choice = kinds ? parent.composition![0].kind : choicesOf(parent).some(c => c.kind === 'oneOf' && c.options.flat().includes(e.id)) && 'oneOf', rules = kinds || dynamic ? [] : rulesFor(parent, e.id);
  const badges: Badge[] = [
    ...e.required && !isPart(e) ? ['required' as const] : [],
    ...choice ? [choice as Badge] : [],
    ...dynamic ? ['entries' as const] : [],
    ...e.role === 'attribute' || e.role === 'text' ? [e.role as Badge] : [],
    ...e.sensitive ? ['sensitive' as const] : [],
  ];
  return {
    key: `${key}/${e.id}`,
    kind: 'field',
    label: e.role === 'text' ? '(text)' : e.name,
    detail: dynamic ? entriesText(e, t => shape(t, schemas).label) : s.label,
    badges,
    ...rules.length && { rule: ruleMark(parent, e.id) },
    notes: [
      ...badges.map(b => badgeText[b]),
      ...e.role === 'entryKey' ? ['the name of one of these properties'] : e.role === 'entryValue' ? ['the value of one of these properties'] : [],
      ...kinds ? ['one of the kinds of value that this can be'] : [],
      ...rules,
      ...e.required || dynamic || kinds || rules.some(r => /^(only there|described) if/.test(r)) ? [] : ['optional'],
      ...e.nullable ? ['can be null'] : [],
      ...e.default === undefined ? [] : [`schema default ${JSON.stringify(e.default)}`],
      ...e.deprecated === true ? ['deprecated'] : [], ...e.access ? [accessText[e.access] ?? e.access] : [],
      ...limitsText(e.type, schemas),
      ...e.description ? [e.description] : [],
      ...Array.isArray(e.examples) && e.examples.length ? ['has examples'] : [],
    ],
    path: here,
    inside: s.inside,
    ...partsOf(s.object).length > 0 && { children: () => fields(e.type, schemas, `${key}/${e.id}`, here, inside) },
  };
}

export const typeOf = (ref: DefinitionRef): Type => ({ ref: { definition: ref.definition } });

/** The element IDs of a path exist in this type. */
export function reaches(type: Type, path: string[], schemas: Schemas): boolean {
  if (!path.length) return true;
  const e = partsOf(shape(type, schemas).object).find(x => x.id === path[0]);
  return Boolean(e) && reaches(e!.type, path.slice(1), schemas);
}

export interface Row {
  node: TreeNode;
  level: number;
  position: number;
  siblings: number;
  /** Undefined when there is nothing to expand. */
  expanded?: boolean;
  parent?: string;
}

/** The rows that are visible. A filter keeps matching fields and what contains them. */
export function rows(roots: TreeNode[], expanded: ReadonlySet<string>, filter = ''): { rows: Row[]; matches: number } {
  const wanted = filter.trim().toLowerCase();
  let matches = 0;
  const visit = (nodes: TreeNode[], level: number, parent?: string): Row[] => {
    const shown = nodes.map(node => {
      const hit = Boolean(wanted) && (node.kind === 'field' || node.kind === 'file' || node.kind === 'definition') && node.label.toLowerCase().includes(wanted);
      if (hit) matches++;
      // Searching stops at a definition inside itself, which would never end.
      const endless = wanted && node.inside && new Set(node.inside).size < node.inside.length;
      const inner = node.children && !endless && (wanted || expanded.has(node.key)) ? visit(node.children(), level + 1, node.key) : [];
      return { node, hit, inner };
    }).filter(x => !wanted || x.hit || x.inner.length);
    return shown.flatMap(({ node, inner }, i) => [
      { node, level, position: i + 1, siblings: shown.length, parent, ...node.children && { expanded: wanted ? inner.length > 0 : expanded.has(node.key) } },
      ...inner,
    ]);
  };
  return { rows: visit(roots, 1), matches };
}
