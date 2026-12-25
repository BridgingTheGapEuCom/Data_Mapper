import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Definition, Type } from '../../src/domain/formats';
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
  ['Code', ['AB', 'ABC', 'ab']], ['Small', ['1', '10', '11']], ['Either', ['one', 'two', 'three']], ['Short', ['ab', 'abc', 'abcd']], ['Kind', ['X', 'Y', 'Z']]];
export const HEAD = `<xs:schema xmlns:xs="${XSD}">
<xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{2}"/><xs:pattern value="[A-Z]{3}"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Small"><xs:restriction base="xs:positiveInteger"><xs:maxExclusive value="11"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Either"><xs:union><xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value="one"/></xs:restriction></xs:simpleType><xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value="two"/></xs:restriction></xs:simpleType></xs:union></xs:simpleType>
<xs:simpleType name="Short0"><xs:restriction base="xs:string"><xs:minLength value="2"/><xs:maxLength value="5"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Short"><xs:restriction base="Short0"><xs:maxLength value="3"/></xs:restriction></xs:simpleType>
<xs:simpleType name="Kind"><xs:restriction base="xs:string"><xs:enumeration value="X"/><xs:enumeration value="Y"/></xs:restriction></xs:simpleType>\n`;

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

/** If a message fits a definition of UDM, as the format describes it. */
export function fits(definitions: Definition[], start: string, message: Node): boolean {
  const by = new Map(definitions.map(d => [d.id, d]));
  const value = (raw: string, t: Type): boolean => {
    const limits: { kind: string; value: unknown }[] = [];
    let x = t;
    while ('ref' in x) { const d = by.get(x.ref.definition)!; limits.push(...d.constraints ?? []); x = d.type; }
    if (!('builtin' in x)) return false;
    const b = x.builtin, s = b === 'string' || b === 'any' ? raw : raw.trim();
    const form: Record<string, RegExp> = { integer: /^[+-]?\d+$/, decimal: /^[+-]?(\d+(\.\d*)?|\.\d+)$/, boolean: /^(true|false|0|1)$/, date: /^\d{4}-\d\d-\d\d$/ };
    if (Object.hasOwn(form, b) && !form[b].test(s)) return false;
    if (b === 'date' && new Date(s).toISOString().slice(0, 10) !== s) return false;
    const v = b === 'integer' || b === 'decimal' ? Number(s) : s, size = [...s].length, n = Number(v);
    return limits.every(({ kind, value: l }) => kind === 'enum' ? (l as unknown[]).includes(v) : kind === 'pattern' ? new RegExp(`^(?:${l as string})$`, 'u').test(s) : kind === 'minimum' ? n >= (l as number) : kind === 'maximum' ? n <= (l as number) : kind === 'minLength' ? size >= (l as number) : kind === 'maxLength' ? size <= (l as number) : false);
  };
  const type = (m: Node, t: Type): boolean => {
    // Says where the schema is, and is not part of the message.
    const n = { ...m, attrs: Object.fromEntries(Object.entries(m.attrs).filter(([k]) => !k.startsWith(`{${XSD}-instance}`))) };
    let x = t;
    while ('ref' in x && !by.get(x.ref.definition)!.constraints) x = by.get(x.ref.definition)!.type;
    if (!('object' in x)) return !n.nodes.length && !Object.keys(n.attrs).length && value(n.text, x);
    const { elements, composition = [] } = x.object, free = new Set(composition.flatMap(c => c.options.flat()));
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
