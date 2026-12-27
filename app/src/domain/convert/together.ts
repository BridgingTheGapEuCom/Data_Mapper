import type { UdmDocument } from '../formats';
import { changesSince, placesIn, type Companion } from './companion';
import { isObject, parse, step, valueAt } from './read';
import { isXml, type Node } from './xml';

// One file can be the original of several schemas. Each of them is exported with its own changes, and they are never put
// together: only the architect knows which of two wishes counts. But when both want to change the same part of the file in
// different ways, no file is given out, because it would be wrong for one of them.

type File = { path: string; bytes: Uint8Array };
/** Another schema of the project that has originals. */
export interface Neighbour { path: string; name: string; doc: UdmDocument; files: File[]; /** Missing if it is not known where its fields come from. Then it is not known what it wants to change either. */ companion?: Companion }
export interface Beside {
  path: string; name: string;
  /** The files that both come from, as they are called in this export. */ files: string[];
  /** Files with the same name and another content: perhaps another version of the same file. They are not compared. */ unlike?: string[];
  /** It is another version of the schema that is exported. They are not compared either. */ sameSchema?: true;
  /** Changes of it that are not in this export. */ changes: number;
  /** The same part of a file, in two ways. */ conflicts: { file: string; line?: number; text: string }[];
}
const plain = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => isObject(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x) ?? 'nothing', equal = (a: unknown, b: unknown) => plain(a) === plain(b);
export const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** An element without what follows from its place: another line is no change. The text of an element with others in it is theirs. */
const said = (n: Node): unknown => ({ name: `{${n.uri}}${n.local}`, attrs: { ...n.attrs }, nodes: n.nodes.map(said), ...!n.nodes.length && { text: n.text } }), content = (v: unknown) => isXml(v) ? said(v) : v;

/** The places that two results of one file have changed in different ways. What only one of them has changed is no conflict. */
export function clashes(was: unknown, a: unknown, b: unknown, at = ''): string[] {
  if (equal(a, b) || equal(was, a) || equal(was, b)) return [];
  if (Array.isArray(was) && Array.isArray(a) && Array.isArray(b) && was.length === a.length && a.length === b.length) return was.flatMap((x, i) => clashes(x, a[i], b[i], `${at}/${i}`));
  if (!isObject(was) || !isObject(a) || !isObject(b)) return [at];
  const all = [...new Set([...Object.keys(was), ...Object.keys(a), ...Object.keys(b)])], fresh = (x: Record<string, unknown>) => Object.keys(x).filter(k => !Object.hasOwn(was, k)).sort().join('\n');
  // Both took the same name away. If they put different ones in its place, it has two new names.
  if (Object.keys(was).some(k => !Object.hasOwn(a, k) && !Object.hasOwn(b, k)) && fresh(a) !== fresh(b)) return [at];
  // Two rules of one declaration belong together: nobody has looked at one with the other.
  const single = (x: Record<string, unknown>) => all.filter(k => !equal(was[k], x[k]) && [was[k], x[k]].every(v => typeof v !== 'object' || v === null)).map(k => `${k} ${plain(x[k])}`), [m, n] = [single(a), single(b)];
  if (m.length && n.length && m.join('\n') !== n.join('\n')) return [at];
  return all.flatMap(k => clashes(was[k], a[k], b[k], at + step(k)));
}
/** All places that are different. "xml": the lists are elements. */
function different(a: unknown, b: unknown, xml: boolean, at = ''): string[] {
  if (equal(a, b)) return [];
  // Elements of XML. A list in JSON is one place, because its entries often belong together.
  if (xml && Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.flatMap((x, i) => different(x, b[i], xml, `${at}/${i}`));
  return isObject(a) && isObject(b) ? [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => different(a[k], b[k], xml, at + step(k))) : [at];
}

/** What another schema wants to do with the same files. "next" gives its originals with its changes, or nothing if they cannot be written now. */
export async function compared(mine: { was: File[]; now?: File[] }, other: Neighbour, /** Another version of the same schema. */ same: boolean, next: () => Promise<File[] | undefined>): Promise<Beside | undefined> {
  const pairs = mine.was.flatMap((f, i) => { const j = other.files.findIndex(o => sameBytes(o.bytes, f.bytes)); return j < 0 ? [] : [{ i, j, path: f.path }]; });
  const called = (p: string) => p.slice(p.lastIndexOf('/') + 1).toLowerCase(), alike = (f: File) => other.files.some((o, j) => called(o.path) === called(f.path) && !pairs.some(p => p.j === j)), unlike = mine.was.filter((f, i) => !pairs.some(p => p.i === i) && alike(f)).map(f => f.path), more = { ...unlike.length && { unlike }, ...same && { sameSchema: true as const } };
  if (!pairs.length && !unlike.length) return undefined;
  if (!pairs.length || same) return { path: other.path, name: other.name, files: pairs.map(p => p.path), ...more, changes: other.companion ? changesSince(other.companion, other.doc).filter(c => !c.own).length : 0, conflicts: [] };
  const mineToo = mine.now ? pairs.filter(p => !sameBytes(mine.now![p.i].bytes, mine.was[p.i].bytes)) : [], { companion } = other;
  if (!companion) return { path: other.path, name: other.name, files: pairs.map(p => p.path), ...more, changes: 0, conflicts: mineToo.map(p => ({ file: p.path, text: `"${other.name}" comes from this file too, but it is not connected with it. So it is not known what it changes there. Connect it with its original first` })) };
  const changes = changesSince(companion, other.doc).filter(c => !c.own), out: Beside = { path: other.path, name: other.name, files: pairs.map(p => p.path), ...more, changes: changes.length, conflicts: [] }, { now } = mine;
  if (!changes.length || !mineToo.length) return out;
  const theirs = await next(), places = placesIn(companion);
  for (const { i, j, path } of mineToo) {
    const base = await parse(path, mine.was[i].bytes), xml = isXml(base.value), before = content(base.value), a = content((await parse(path, now![i].bytes)).value);
    // Something new has no place yet. The nearest thing around it that is there has the line.
    const line = (p: string) => { let q = xml ? p.replace(/\/(attrs|text|name)(\/.*)?$|\/nodes$/, '') : p; while (q && valueAt(base.value, q) === undefined) q = q.slice(0, q.lastIndexOf('/')); return base.line(q); };
    if (theirs) { for (const p of clashes(before, a, content((await parse(path, theirs[j].bytes)).value))) out.conflicts.push({ file: path, line: line(p), text: `"${other.name}" changes the same part of this file in another way` }); continue; }
    // What the other one wants is not finished, so it is only known where it is.
    const touched = different(before, a, xml), near = (p: string) => touched.some(t => t === p || t.startsWith(`${p}/`) || p.startsWith(`${t}/`)), own = other.doc.definitions, seen = new Set<string>();
    for (const c of changes) {
      const home = places[c.id] ?? places[own.find(d => 'object' in d.type && d.type.object.elements.some(e => e.id === c.id))?.id ?? ''] ?? [];
      if (!home.length && !out.conflicts.some(x => x.text.includes(`(${c.at}:`))) out.conflicts.push({ file: path, text: `"${other.name}" has a change without a place in this file yet (${c.at}: ${c.text}), and it cannot be written yet. So it is not known if both fit together` });
      for (const l of home) if (l.startsWith(`${j}#`)) { const p = l.slice(l.indexOf('#') + 1); if (near(p) && !seen.has(p)) { seen.add(p); out.conflicts.push({ file: path, line: line(p), text: `"${other.name}" changes the same part of this file (${c.at}: ${c.text}), and this change cannot be written yet. So it is not known if both fit together` }); } }
    }
  }
  return out;
}
