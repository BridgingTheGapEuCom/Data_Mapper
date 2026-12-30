import { Sources } from '../../src/domain/convert/sources';
import { XmlText } from '../../src/domain/convert/xmlText';
import { xsd } from '../../src/domain/convert/xsd';
import { XsdPlaces, type Declaration, type Use } from '../../src/domain/convert/xsdPlaces';
import { XSD } from '../../src/domain/convert/xsdTypes';
import type { UpdateAnswer } from '../../src/domain/convert/update';
import { imported, update, type Udm } from './updating';

// Small XSD files, and what the application says about them.

export type Files = Record<string, string | Uint8Array>;
export const bytes = (s: string | Uint8Array) => typeof s === 'string' ? new TextEncoder().encode(s) : s;
export const xs = (inner: string, attrs = '') => `<xs:schema xmlns:xs="${XSD}" ${attrs}>${inner}</xs:schema>`;
/** A schema with the namespace "urn:t" for the names without a prefix and for "t:". */
export const xt = (inner: string, attrs = '') => xs(inner, `xmlns="urn:t" xmlns:t="urn:t" targetNamespace="urn:t" elementFormDefault="qualified" ${attrs}`);

/** The first file is the main one. */
export async function graph(files: string | Files): Promise<XsdPlaces> {
  const all: Files = typeof files === 'string' ? { 'a.xsd': files } : files, s = new Sources(Object.entries(all).map(([path, x]) => ({ path, bytes: bytes(x) })), Object.keys(all)[0]);
  await s.open({ references: xsd.references, areas: v => xsd.areas(v, v, '') });
  return new XsdPlaces(s);
}
export const nameOf = (d?: Declaration) => !d ? '-' : d.name ? `${d.what} {${d.name.uri}}${d.name.local}` : `${d.what} without a name`;
/** Each use in one line: what is written, and what it means. */
export const said = (u: Use) => `${u.how} ${u.written} → ${u.state === 'known' ? `${nameOf(u.to)} in ${u.to!.file}` : u.state}${u.notImported ? ', not imported' : ''}`;
/** What is declared with this name. In more than one place: the one in this file, or in the declaration with this name. */
export function one(g: XsdPlaces, what: string, local: string, where?: string): Declaration {
  const inside = (d: Declaration): boolean => where === undefined || d.file === where || (d.in !== undefined && (d.in.name?.local === where || inside(d.in)));
  const all = g.declarations.filter(d => d.what === what && d.name?.local === local && inside(d));
  if (all.length !== 1) throw new Error(`${all.length} times ${what} "${local}"`);
  return all[0];
}
/** The changes that a later editor could make, by hand: another value for an attribute, found by a text that is there only once. */
export function changed(file: string, ...changes: [string, string][]): string {
  return changes.reduce((s, [a, b]) => { if (s.split(a).length !== 2) throw new Error(`"${a}" is there ${s.split(a).length - 1} times`); return s.replace(a, () => b); }, file);
}
export { XmlText };

// ---- one element "r", its changes in UDM, and what comes out ----
export const m = (inner: string, attrs = '') => `<r xmlns="urn:t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"${attrs}>${inner}</r>`;
export const el = (n: string, t = 'xs:string', o = '') => `<xs:element name="${n}" type="${t}"${o && ` ${o}`}/>`, seq = (...e: string[]) => `<xs:sequence>${e.join('')}</xs:sequence>`, type = (base: string, own: string) => `<xs:simpleType><xs:restriction base="${base}">${own}</xs:restriction></xs:simpleType>`;
export const r = (content: string, more = '', keys = '') => xt(`<xs:element name="r"><xs:complexType>${content}</xs:complexType>${keys}</xs:element>${more}`), inType = (n: string, base: string, own: string, o = '') => `<xs:element name="${n}"${o && ` ${o}`}>${type(base, own)}</xs:element>`;
/** Not letter by letter in one step: later pairs can have what an earlier one has written. */
export const with_ = (text: string, to: [string, string][]) => { const at = to.map(([a, b]) => { if (text.split(a).length !== 2) throw new Error(`"${a}" is there ${text.split(a).length - 1} times`); return { i: text.indexOf(a), a, b }; }).sort((x, y) => y.i - x.i); return at.reduce((s, { i, a, b }) => s.slice(0, i) + b + s.slice(i + a.length), text); };
export const run = async (text: string | Uint8Array, change: (u: Udm) => void, more?: Parameters<typeof imported>[1]) => { const i = await imported([{ path: 'a.xsd', bytes: typeof text === 'string' ? bytes(text) : text }], more); if (!i) throw new Error('It cannot be imported'); return (await update(i, change)).answer; };
export const reasons = (a: UpdateAnswer) => [a.problem, ...a.rows.flatMap(x => x.reasons.map(y => y.text))].filter(x => x !== undefined).join('\n');
