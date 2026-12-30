import { choicesOf } from '../../src/domain/formats';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Definition, Element, Type } from '../../src/domain/formats';
import type { Node } from '../../src/domain/convert/xml';
import { XSD } from '../../src/domain/convert/xsdTypes';
import type { Random } from './random';

// Random XSD files, messages for them, and two judges: xmllint for the XSD, and a small one for UDM.

export const hasXmllint = spawnSync('xmllint', ['--version']).status === 0;
/** What xmllint says about each file. Nothing if the schema itself is not valid. */
export function xmllint(files: string[], schema?: string): boolean[] | undefined {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'btg-xsd-'));
  try {
    const at = files.map((f, i) => { const p = path.join(dir, `${i}.xml`); fs.writeFileSync(p, f); return p; }), xsd = path.join(dir, 's.xsd');
    if (schema !== undefined) fs.writeFileSync(xsd, schema);
    const r = spawnSync('xmllint', ['--noout', '--nonet', ...schema === undefined ? [] : ['--schema', xsd], ...at], { encoding: 'utf8', maxBuffer: 1e9 });
    if (schema !== undefined) return r.status === 5 || /failed to compile|Schemas parser error/.test(r.stderr) ? undefined : at.map(p => r.stderr.includes(`${p} validates\n`));
    return at.map(p => !new RegExp(`^${p.replaceAll('.', '\\.')}:\\d+: .*error`, 'm').test(r.stderr));
  } finally { fs.rmSync(dir, { recursive: true }); }
}

const SIMPLE: [string, string[]][] = [['xs:string', ['x', '', 'abc def']], ['xs:integer', ['7', '-3', 'x', '1.5']], ['xs:positiveInteger', ['1', '0', '12']], ['xs:decimal', ['1.50', '-2', 'y']], ['xs:boolean', ['true', '0', 'yes']], ['xs:date', ['2026-01-31', '2026-02-30']], ['xs:byte', ['127', '128']],
  ['Code', ['AB', 'ABC', 'ab']], ['Small', ['1', '10', '11']], ['Either', ['one', 'two', 'three']], ['Short', ['ab', 'abc', 'abcd']], ['Kind', ['X', 'Y', 'Z']], ['Money', ['1.50', '1.500', '1.505', '1234.5', '0', '99999']], ['Part', ['0.5', '0', '1', '0.05']]];
export const HEAD = `<xs:schema xmlns:xs="${XSD}">
<xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{2}"/><xs:pattern value="[A-Z]{3}"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Small"><xs:restriction base="xs:positiveInteger"><xs:maxExclusive value="11"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Either"><xs:union><xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value="one"/></xs:restriction></xs:simpleType><xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value="two"/></xs:restriction></xs:simpleType></xs:union></xs:simpleType>
<xs:simpleType name="Short0"><xs:restriction base="xs:string"><xs:minLength value="2"/><xs:maxLength value="5"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Short"><xs:restriction base="Short0"><xs:maxLength value="3"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Kind"><xs:restriction base="xs:string"><xs:enumeration value="X"/><xs:enumeration value="Y"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Money"><xs:restriction base="xs:decimal"><xs:totalDigits value="5"/><xs:fractionDigits value="2"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Part"><xs:restriction base="xs:decimal"><xs:minExclusive value="0"/><xs:maxExclusive value="1"/></xs:restriction></xs:simpleType>\n`;

/** A random schema, and a function that writes a random message, which is often wrong. "ordered": what is wrong is not only the order. */
export function randomXsd(r: Random): { text: string; message: () => { text: string; ordered: boolean } } {
  let n = 0, ordered = true;
  const int = (a: number, b: number) => a + r.below(b - a + 1);
  const types: string[] = [], occurs = (): [string, number, number] => { const [a, b] = r.one([[1, 1], [1, 1], [1, 1], [0, 1], [0, 1], [1, Infinity], [0, Infinity], [2, 3], [0, 2]]); return [`${a === 1 ? '' : ` minOccurs="${a}"`}${b === 1 ? '' : ` maxOccurs="${b === Infinity ? 'unbounded' : b}"`}`, a, b]; };
  type Part = { xsd: string; say: () => string };
  const many = (a: number, b: number, say: () => string) => () => { const k = r.chance(0.07) ? int(0, 4) : int(a, Math.min(b, a + 2)); return Array.from({ length: k }, say).join(''); };
  const attributes = (): Part => {
    const all = Array.from({ length: int(0, 2) }, (_, i): Part => { const [t, v] = r.one(SIMPLE), need = r.chance(0.5); return { xsd: `<xs:attribute name="t${i}" type="${t}"${need ? ' use="required"' : ''}/>`, say: () => r.chance(need ? 0.93 : 0.5) ? ` t${i}="${r.chance(0.85) ? v[0] : r.one(v)}"` : '' }; });
    return { xsd: all.map(a => a.xsd).join(''), say: () => all.map(a => a.say()).join('') };
  };
  const element = (depth: number, name = `e${++n}`): Part => {
    const [o, a, b] = occurs();
    if (depth > 2 || r.chance(0.7)) { const [t, v] = r.one(SIMPLE); return { xsd: `<xs:element name="${name}" type="${t}"${o}/>`, say: many(a, b, () => `<${name}>${r.chance(0.92) ? v[0] : r.one(v)}</${name}>`) }; }
    if (r.chance(0.25)) {
      const [t, v] = r.one(SIMPLE), at = attributes();
      return { xsd: `<xs:element name="${name}"${o}><xs:complexType><xs:simpleContent><xs:extension base="${t}">${at.xsd}</xs:extension></xs:simpleContent></xs:complexType></xs:element>`, say: many(a, b, () => `<${name}${at.say()}>${r.chance(0.9) ? v[0] : r.one(v)}</${name}>`) };
    }
    const inner = particle(depth + 1), at = attributes();
    if (r.chance(0.4)) {
      const base = `T${++n}`, more = r.chance(0.5) ? particle(depth + 1) : undefined, extra = more && `X${n}`;
      types.push(`<xs:complexType name="${base}">${inner.xsd}${at.xsd}</xs:complexType>`);
      if (more) types.push(`<xs:complexType name="${extra}"><xs:complexContent><xs:extension base="${base}">${more.xsd}</xs:extension></xs:complexContent></xs:complexType>`);
      return { xsd: `<xs:element name="${name}" type="${extra ?? base}"${o}/>`, say: many(a, b, () => `<${name}${at.say()}>${inner.say()}${more?.say() ?? ''}</${name}>`) };
    }
    return { xsd: `<xs:element name="${name}"${o}><xs:complexType>${inner.xsd}${at.xsd}</xs:complexType></xs:element>`, say: many(a, b, () => `<${name}${at.say()}>${inner.say()}</${name}>`) };
  };
  const particle = (depth: number, inside = false): Part => {
    const kind = r.one(['sequence', 'sequence', 'choice']), [o, a, b] = r.chance(inside ? 0.4 : 0.15) ? occurs() : ['', 1, 1] as [string, number, number];
    // Alternatives often have fields with the same names.
    const shared = kind === 'choice' && r.chance(0.3) ? `s${++n}` : undefined;
    const parts = Array.from({ length: int(1, 4) }, () => shared ? ((x: Part, y: Part): Part => ({ xsd: `<xs:sequence>${x.xsd}${y.xsd}</xs:sequence>`, say: () => x.say() + y.say() }))(element(depth + 1), element(3, shared)) : depth < 3 && r.chance(0.25) ? particle(depth + 1, true) : element(depth + 1));
    const once = kind === 'choice' ? () => { const i = int(0, parts.length - 1); return parts.map((p, j) => j === i || r.chance(0.06) ? p.say() : '').join(''); } : () => parts.map(p => p.say()).join('');
    return { xsd: `<xs:${kind}${o}>${parts.map(p => p.xsd).join('')}</xs:${kind}>`, say: a === 1 && b === 1 && !r.chance(0.3) ? once : () => { let k = 0; const s = many(a, b, () => { k++; return once(); })(); if (k > b) ordered = false; return s; } };
  };
  const root = particle(0), at = attributes();
  return { text: `${HEAD}${types.join('\n')}<xs:element name="Root"><xs:complexType>${root.xsd}${at.xsd}</xs:complexType></xs:element></xs:schema>`, message: () => { ordered = true; const text = `<Root${at.say()}>${root.say()}</Root>`; return { text, ordered }; } };
}

/** A random schema where nearly everything is used in several places: types, base types, groups, groups of attributes and global elements, also inside of each other. */
export function randomShared(r: Random): { text: string; message: () => string } {
  type Part = { xsd: string; say: (deep: number) => string };
  let n = 0;
  const out: string[] = [], groups: Part[] = [], attributeGroups: Part[] = [], globals: { name: string; say: (deep: number) => string }[] = [], types: { name: string; inner: Part; attrs: Part }[] = [];
  const often = (): [string, number, number] => r.one([['', 1, 1], ['', 1, 1], [' minOccurs="0"', 0, 1], [' maxOccurs="3"', 1, 3], [' minOccurs="0" maxOccurs="unbounded"', 0, 3]]);
  const many = ([, a, b]: [string, number, number], say: () => string) => Array.from({ length: r.chance(0.08) ? r.below(4) : a + r.below(b - a + 1) }, say).join('');
  const word = (v: string[]) => r.chance(0.92) ? v[0] : r.one(v), list = (all: Part[]): Part => ({ xsd: all.map(p => p.xsd).join(''), say: d => all.map(p => p.say(d)).join('') }), times = (k: number, make: () => Part) => list(Array.from({ length: k }, make));
  const attribute = (): Part => { const name = `t${++n}`, [t, v] = r.one(SIMPLE), need = r.chance(0.5); return { xsd: `<xs:attribute name="${name}" type="${t}"${need ? ' use="required"' : ''}/>`, say: () => r.chance(need ? 0.95 : 0.5) ? ` ${name}="${word(v)}"` : '' }; };
  const field = (): Part => {
    const o = often();
    if (globals.length && r.chance(0.3)) { const g = r.one(globals); return { xsd: `<xs:element ref="${g.name}"${o[0]}/>`, say: d => many(o, () => g.say(d)) }; }
    const name = `e${++n}`;
    if (types.length && r.chance(0.5)) { const t = r.one(types); return { xsd: `<xs:element name="${name}" type="${t.name}"${o[0]}/>`, say: d => d > 4 ? '' : many(o, () => `<${name}${t.attrs.say(d)}>${t.inner.say(d + 1)}</${name}>`) }; }
    const [t, v] = r.one(SIMPLE); return { xsd: `<xs:element name="${name}" type="${t}"${o[0]}/>`, say: () => many(o, () => `<${name}>${word(v)}</${name}>`) };
  };
  // An element cannot be there twice in one sequence, so each group and each global element is taken once.
  const content = (): Part => { const seen = new Set<string>(), all = Array.from({ length: 1 + r.below(3) }, () => groups.length && r.chance(0.35) ? r.one(groups) : field()).filter(p => { const k = p.xsd.match(/ref="([^"]*)"/)?.[1] ?? p.xsd; return !seen.has(k) && Boolean(seen.add(k)); }); return { xsd: `<xs:sequence>${all.map(p => p.xsd).join('')}</xs:sequence>`, say: d => all.map(p => p.say(d)).join('') }; };
  const attributes = (): Part => attributeGroups.length && r.chance(0.5) ? r.one(attributeGroups) : times(r.below(2), attribute);
  for (let i = 0; i < 3; i++) { const name = `g${++n}`, [t, v] = r.one(SIMPLE); out.push(`<xs:element name="${name}" type="${t}"/>`); globals.push({ name, say: () => `<${name}>${word(v)}</${name}>` }); }
  for (let i = 0; i < 2; i++) { const name = `AG${++n}`, inner = times(1 + r.below(2), attribute); out.push(`<xs:attributeGroup name="${name}">${inner.xsd}</xs:attributeGroup>`); attributeGroups.push({ xsd: `<xs:attributeGroup ref="${name}"/>`, say: inner.say }); }
  for (let i = 0; i < 2; i++) { const name = `G${++n}`, inner = times(1 + r.below(2), field); out.push(`<xs:group name="${name}"><xs:sequence>${inner.xsd}</xs:sequence></xs:group>`); groups.push({ xsd: `<xs:group ref="${name}"/>`, say: inner.say }); }
  for (let i = 0; i < 3; i++) {
    const name = `T${++n}`, inner = content(), attrs = attributes(); out.push(`<xs:complexType name="${name}">${inner.xsd}${attrs.xsd}</xs:complexType>`); types.push({ name, inner, attrs });
    if (r.chance(0.6)) { const more = `X${++n}`, own = times(1, () => { const e = `e${++n}`, [t, v] = r.one(SIMPLE); return { xsd: `<xs:element name="${e}" type="${t}"/>`, say: () => `<${e}>${word(v)}</${e}>` }; }); out.push(`<xs:complexType name="${more}"><xs:complexContent><xs:extension base="${name}"><xs:sequence>${own.xsd}</xs:sequence></xs:extension></xs:complexContent></xs:complexType>`); types.push({ name: more, inner: list([inner, own]), attrs }); }
  }
  const root = content(), more = times(2, field), attrs = attributes();
  return { text: `${HEAD}${out.join('\n')}\n<xs:element name="Root"><xs:complexType><xs:sequence>${root.xsd.replace(/^<xs:sequence>|<\/xs:sequence>$/g, '')}<xs:element name="z"><xs:complexType><xs:sequence>${more.xsd}</xs:sequence></xs:complexType></xs:element></xs:sequence>${attrs.xsd}</xs:complexType></xs:element></xs:schema>`, message: () => `<Root${attrs.say(0)}>${root.say(0)}<z>${more.say(0)}</z></Root>` };
}

/** If a message fits a definition of UDM, as the format describes it. */
export function fits(definitions: Definition[], start: string, message: Node): boolean {
  const by = new Map(definitions.map(d => [d.id, d]));
  const value = (raw: string, t: Type): boolean => {
    const limits: { kind: string; value: unknown }[] = [];
    let x = t;
    while ('ref' in x) { const d = by.get(x.ref.definition)!; limits.push(...d.constraints ?? []); x = d.type; }
    if ('union' in x) return x.union.options.some(o => value(raw, o.type));
    if (!('builtin' in x)) return false;
    const b = x.builtin, s = b === 'string' || b === 'any' ? raw : raw.trim();
    const form: Record<string, RegExp> = { integer: /^[+-]?\d+$/, decimal: /^[+-]?(\d+(\.\d*)?|\.\d+)$/, boolean: /^(true|false|0|1)$/, date: /^\d{4}-\d\d-\d\d$/ };
    if (Object.hasOwn(form, b) && !form[b].test(s)) return false;
    if (b === 'date' && new Date(s).toISOString().slice(0, 10) !== s) return false;
    const v = b === 'integer' || b === 'decimal' ? Number(s) : b === 'boolean' ? s === 'true' || s === '1' : s, size = [...s].length, n = Number(v), [whole, part = ''] = s.replace(/^[+-]/, '').replace(/^0+/, '').split('.'), digits = part.replace(/0+$/, '');
    return limits.every(({ kind, value: l }) => kind === 'enum' ? (l as unknown[]).includes(v) : kind === 'pattern' ? new RegExp(`^(?:${l as string})$`, 'u').test(s) : kind === 'minimum' ? n >= (l as number) : kind === 'maximum' ? n <= (l as number) : kind === 'minLength' ? size >= (l as number) : kind === 'maxLength' ? size <= (l as number)
      : kind === 'exclusiveMinimum' ? n > (l as number) : kind === 'exclusiveMaximum' ? n < (l as number) : kind === 'fractionDigits' ? digits.length <= (l as number) : kind === 'totalDigits' ? whole.length + digits.length <= (l as number) : kind === 'format');
  };
  const type = (m: Node, t: Type): boolean => {
    // Says where the schema is, and is not part of the message.
    const n = { ...m, attrs: Object.fromEntries(Object.entries(m.attrs).filter(([k]) => !k.startsWith(`{${XSD}-instance}`))) };
    let x = t;
    while ('ref' in x && !by.get(x.ref.definition)!.constraints) x = by.get(x.ref.definition)!.type;
    if (!('object' in x)) return !n.nodes.length && !Object.keys(n.attrs).length && value(n.text, x);
    const { elements } = x.object, composition = choicesOf(x.object), free = new Set(composition.flatMap(c => c.options.flat()));
    const there = new Map(elements.map(e => [e.id, e.role === 'attribute' ? e.name in n.attrs ? 1 : 0 : e.role === 'text' ? 1 : n.nodes.filter(c => c.local === e.name).length]));
    if (Object.keys(n.attrs).some(k => !elements.some(e => e.role === 'attribute' && e.name === k)) || n.nodes.some(c => !elements.some(e => e.role === 'element' && e.name === c.local)) || (n.text.trim() && !n.nodes.length && !elements.some(e => e.role === 'text'))) return false;
    for (const e of elements) {
      const k = there.get(e.id)!;
      if (!k) { if (e.required && !free.has(e.id)) return false; continue; }
      if (e.role !== 'element') { if (!value(e.role === 'text' ? n.text : n.attrs[e.name], e.type)) return false; continue; }
      let item = e.type;
      while ('ref' in item && !by.get(item.ref.definition)!.constraints) item = by.get(item.ref.definition)!.type;
      const list = 'array' in item ? item.array : undefined;
      if (list ? k < (list.minItems ?? 0) || k > (list.maxItems ?? Infinity) : k > 1) return false;
      if (!n.nodes.filter(c => c.local === e.name).every(c => type(c, list ? list.items : e.type))) return false;
    }
    return composition.every(c => {
      const used = c.options.filter(o => o.some(id => there.get(id)));
      return used.length <= 1 && (used.length === 1 || !c.required) && used.every(o => o.every(id => there.get(id) || !elements.find(e => e.id === id)!.required));
    });
  };
  return type(message, by.get(start)!.type);
}

/** A random schema of UDM for XML, and a function that writes a random message in the order of the fields. */
export function randomXmlUdm(r: Random): { definitions: Definition[]; message: () => string } {
  const made: Definition[] = [], by = new Map<string, Definition>();
  let n = 0;
  const own = (more: Omit<Definition, 'id'>, id = `d${++n}`): Type => { const d = { id, ...more }; made.push(d); by.set(id, d); return { ref: { definition: id } }; };
  const VALUES: Record<string, string[]> = { string: ['', 'x', 'AB', 'ABC', 'abcdef', '7'], integer: ['0', '1', '5', '12', 'x', '1.5'], decimal: ['0.5', '1', '-3', '12.25', 'x'], boolean: ['true', '0', 'x'], date: ['2026-01-31', '2026-02-30'] };
  const value = (): Type => {
    // A text comes last, because everything is a text.
    if (r.chance(0.12)) return own({ ...r.chance(0.4) && { name: `N${++n}` }, type: { union: { kind: 'anyOf', options: ['integer', 'boolean', 'date'].map(b => ({ id: `o${++n}`, name: b, type: { builtin: b } })).slice(r.below(2)) } } });
    const b = r.one(Object.keys(VALUES)), number = b === 'integer' || b === 'decimal', plain = { builtin: b };
    if (r.chance(0.5)) return plain;
    const limits: NonNullable<Definition['constraints']> = b === 'string' ? r.some<{ kind: string; value: unknown }>([{ kind: 'minLength', value: r.below(3) }, { kind: 'maxLength', value: 1 + r.below(4) }, { kind: 'pattern', value: r.one(['[A-Z]{2}', 'x|AB', '^[A-Z]+$', '(?:x|[^a-c])*?']) }], 0.4) : number ? r.some([{ kind: 'minimum', value: r.one([0, 0.5, 1]) }, { kind: 'maximum', value: r.one([4.5, 5, 0]) }, ...b === 'decimal' ? [{ kind: 'exclusiveMinimum', value: r.one([0, 0.5]) }, { kind: 'exclusiveMaximum', value: r.one([5, 12.25]) }, { kind: 'fractionDigits', value: r.one([0, 1]) }, { kind: 'totalDigits', value: r.one([2, 3]) }] : []], b === 'decimal' ? 0.35 : 0.6) : [];
    if (r.chance(0.3) && b !== 'date') limits.push({ kind: 'enum', value: { string: ['x', 'AB', ''], integer: [0, 5, 0.5], decimal: [0.5, 1], boolean: [true] }[b] });
    const first = own({ ...r.chance(0.4) && { name: `N${++n}` }, type: plain, ...limits.length && { constraints: limits } });
    return r.chance(0.25) && (number || b === 'string') ? own({ type: first, constraints: [number ? { kind: 'maximum', value: r.one([3, 9]) } : { kind: 'maxLength', value: r.one([1, 5]) }] }) : first;
  };
  const object = (depth: number, id?: string): Type => {
    const elements: Element[] = [], add = (role: string, name: string, type: Type) => elements.push({ id: `f${++n}`, name, role, required: r.chance(0.5), nullable: role === 'element' && r.chance(0.1), type, ...r.chance(0.1) && { description: 'a < b & "c"\n-- d' }, ...'builtin' in type && r.chance(0.2) && { default: { string: 'x', integer: 5, decimal: 0.5, boolean: true, date: '2026-01-31' }[type.builtin] } });
    for (let i = r.below(3); i > 0; i--) add('attribute', `t${i}`, value());
    if (r.chance(0.12)) add('text', 'value', value());
    else for (let i = 1 + r.below(4); i > 0; i--) add('element', `e${++n}`, type(depth + 1));
    const ids = elements.filter(e => e.role === 'element').map(e => e.id), options = ids.length > 1 && r.chance(0.35) ? ids.length > 3 ? [ids.slice(0, 2), ids.slice(2)] : [[ids[0]], ids.slice(1)] : undefined;
    return own({ ...id ? { name: 'Root' } : r.chance(0.3) && { name: `N${++n}` }, type: { object: { elements, ...options && { composition: [{ kind: 'oneOf', required: r.chance(0.5), options }] } } } }, id);
  };
  const type = (depth: number): Type => {
    const one = depth < 3 && r.chance(0.4) ? object(depth) : value();
    if (!r.chance(0.3)) return one;
    const minItems = r.below(3);
    return own({ type: { array: { items: one, ...r.chance(0.7) && { minItems }, ...r.chance(0.4) && { maxItems: minItems + r.below(3) + 1 } } } });
  };
  object(0, 'root');
  const text = (t: Type): string => { while ('ref' in t) { const d = by.get(t.ref.definition)!, e = d.constraints?.find(c => c.kind === 'enum'); if (e && r.chance(0.7)) return String(r.one(e.value as unknown[])); t = d.type; }
    if ('union' in t) return text(r.one(t.union.options).type); return r.one(VALUES[(t as { builtin: string }).builtin].slice(0, r.chance(0.8) ? 3 : undefined)); };
  const say = (name: string, t: Type): string => {
    let x = t;
    while ('ref' in x) x = by.get(x.ref.definition)!.type;
    if ('array' in x) { const { items, minItems = 0, maxItems = 4 } = x.array; return Array.from({ length: r.chance(0.1) ? r.below(5) : minItems + r.below(Math.max(1, maxItems - minItems + 1)) }, () => say(name, items)).join(''); }
    if (!('object' in x)) return `<${name}>${text(t)}</${name}>`;
    const { elements } = x.object, [c] = choicesOf(x.object), used = c && (c.required || r.chance(0.7)) ? r.one(c.options) : [], all = c?.options.flat() ?? [], there = elements.filter(e => r.chance(0.03) || (all.includes(e.id) ? used.includes(e.id) && (e.required || r.chance(0.7)) : r.chance(e.required ? 0.97 : 0.5)));
    return `<${name}${there.filter(e => e.role === 'attribute').map(e => ` ${e.name}="${text(e.type)}"`).join('')}>${there.filter(e => e.role !== 'attribute').map(e => e.role === 'text' ? text(e.type) : say(e.name, e.type)).join('')}</${name}>`;
  };
  return { definitions: [by.get('root')!, ...made.filter(d => d.id !== 'root')], message: () => say('Root', { ref: { definition: 'root' } }) };
}
