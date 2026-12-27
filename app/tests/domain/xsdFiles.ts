import { Sources } from '../../src/domain/convert/sources';
import { XmlText } from '../../src/domain/convert/xmlText';
import { xsd } from '../../src/domain/convert/xsd';
import { XsdPlaces, type Declaration, type Use } from '../../src/domain/convert/xsdPlaces';
import { XSD } from '../../src/domain/convert/xsdTypes';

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
