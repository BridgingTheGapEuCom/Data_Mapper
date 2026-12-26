import { around, placeIn } from './convert/decide';
import { idsOf } from './convert/companion';
import type { FileRef, UdmDocument } from './formats';
import { fileName, find, folderOf, mappingsOf, type Project } from './project';
import { withFiles } from './edit';
import { findingsOf, schemaUsers, usedIn, type Consequence, type SchemaUser } from './schemaUse';

// What a change of some parts of a schema means for the project, before it is made. Two things are kept apart: if the
// references still lead somewhere, which is certain, and if a mapping still fits, which only the checker can say in part.

export interface Affected {
  user: SchemaUser;
  /** "names": it names an affected part. "inside": only an object that has one inside. "reuses": only over another mapping. */ how: 'names' | 'inside' | 'reuses';
  /** The affected parts that it names, or the objects around them, or the mappings. */ at: string[];
  /** For an integration that names a part: its mappings that are affected too. */ with?: string[];
  /** New errors and warnings, and new remarks. For an integration, also those of its mappings. */ worse: number; notes: number;
}
/** "yours": the change that was made in the schema brings it already, and not the decision. */
export type Effect = Consequence & { yours: boolean };
export interface ProjectImpact {
  mappings: Affected[]; integrations: Affected[];
  added: Effect[]; gone: Consequence[];
  /** The objects and fields that have an affected part inside. */ holders: string[];
  /** IDs that would not be there any more. */ lost: string[];
  /** What nobody can say, in words. */ unsure: string[];
}

/** "before" is the schema without the change that the architect decides about. "ids" are the parts that change. */
export function projectImpact(project: Project, path: string, { ids, next, before }: { ids: string[]; next: UdmDocument; before?: UdmDocument }): ProjectImpact {
  const doc = project.schemas.find(s => s.path === path)!.doc, used = usedIn(project, path), outer = around(next, ids), there = new Set(idsOf(next.definitions)), unsure: string[] = [];
  const name = (id: string) => placeIn(next, id) ?? placeIn(doc, id), names = (all: string[]) => [...new Set(all.flatMap(id => name(id) ?? []))];

  // ---- the checker, for the three states ----
  const with_ = (d: UdmDocument) => findingsOf(withFiles(project, new Map([[path, JSON.stringify(d)]])), path), now = findingsOf(project, path), after = with_(next), first = before ? with_(before) : now;
  const added = [...after].filter(([k]) => !first.has(k)).map(([k, c]) => ({ ...c, yours: now.has(k) })), gone = [...first].filter(([k]) => !after.has(k)).map(([, c]) => c);
  for (const c of after.values()) if (c.finding.message.startsWith('The check stopped')) unsure.push(`The checker could not finish with ${c.name}, so it is not known what it would find`);
  const said = (hit: (c: Consequence) => boolean) => { const all = added.filter(hit), worse = all.filter(c => c.finding.severity === 'error' || c.finding.severity === 'warning').length; return { worse, notes: all.length - worse }; };

  // ---- who uses it ----
  const direct = new Map<string, { user: SchemaUser; ids: string[] }>(), over = new Map<string, { user: SchemaUser; ids: string[] }>(), key = (u: { path: string; mapping?: string }) => `${u.path} ${u.mapping ?? ''}`;
  for (const [list, all] of [[direct, ids], [over, [...outer]]] as const) for (const id of all) for (const user of used.get(id) ?? []) { const x = list.get(key(user)) ?? { user, ids: [] }; x.ids.push(id); list.set(key(user), x); }
  const affected = new Map<string, Affected>(), put = (user: SchemaUser, how: Affected['how'], at: string[]) => { if (!affected.has(key(user))) affected.set(key(user), { user, how, at, ...said(c => c.path === user.path && c.mapping === user.mapping) }); };
  // What a mapping does with a field takes longer to find. With very many fields, their names have to be enough.
  const named = [...new Set([...direct.values()].flatMap(x => x.ids))], does = named.length <= 20 ? named.flatMap(id => schemaUsers(project, path, id)) : [];
  for (const { user, ids } of direct.values()) { const all = does.filter(u => key(u) === key(user)); put(all[0] ?? user, 'names', all.length ? all.map(u => u.text) : names(ids)); }
  for (const { user, ids } of over.values()) put(user, 'inside', names(ids));
  for (const unit of project.units) {
    const all = mappingsOf(unit), user = (m: (typeof all)[number]): SchemaUser => ({ path: m.path, mapping: m.mapping.id, name: m.mapping.name ?? m.mapping.id, text: '' });
    // A mapping can reuse one that reuses another one.
    for (let n = -1; n !== affected.size;) {
      n = affected.size;
      for (const m of all) { const over = all.filter(o => o !== m && affected.has(key(user(o))) && uses(m.mapping.operations).includes(o.mapping.id)); if (over.length) put(user(m), 'reuses', over.map(o => o.mapping.name ?? o.mapping.id)); }
    }
    if (!unit.integration) continue;
    const { path: file, doc: integration } = unit.integration, mine = all.filter(m => affected.has(key(user(m))));
    if (mine.length) {
      const by = { path: file, name: integration.name ?? fileName(file), text: '' }, theirs = mine.map(m => m.mapping.name ?? m.mapping.id), there = affected.get(key(by)), counts = said(c => (c.path === file && c.mapping === undefined) || mine.some(m => c.path === m.path && c.mapping === m.mapping.id));
      affected.set(key(by), there ? { ...there, with: theirs, ...counts } : { user: by, how: 'reuses', at: theirs, ...counts });
    }
    for (const ref of integration.mappingFiles ?? []) if (!find(ref, unit.folder, unit.mappingFiles).length) unsure.push(`${integration.name ?? file} lists the mapping file "${ref.path ?? ref.document}", which is not in the project or cannot be read`);
  }

  // ---- what could use it, and nobody can say ----
  for (const file of project.broken) if (/\.bmdl\.json$|(^|\/)integration\.json$/.test(file)) unsure.push(`${file} cannot be read, so it is not known if it uses this schema`);
  const lists = (refs: FileRef[], folder: string, who: string) => { if (refs.some(r => r.document === doc.id && !find(r, folder, project.schemas).length)) unsure.push(`${who} lists this schema with a version or a place where it is not`); };
  for (const unit of project.units) {
    for (const m of mappingsOf(unit)) lists(m.mapping.schemas, folderOf(m.path), m.mapping.name ?? m.mapping.id);
    if (unit.integration) lists(unit.integration.doc.schemas, unit.folder, unit.integration.doc.name ?? unit.integration.path);
  }
  const all = [...affected.values()];
  return { mappings: all.filter(a => a.user.mapping !== undefined), integrations: all.filter(a => a.user.mapping === undefined), added, gone, holders: names([...outer]), lost: names(idsOf(doc.definitions).filter(id => !there.has(id))), unsure: [...new Set(unsure)] };
}

/** The mappings that are reused, wherever that is written. */
function uses(x: unknown): string[] {
  if (Array.isArray(x)) return x.flatMap(uses);
  if (typeof x !== 'object' || x === null) return [];
  return Object.entries(x).flatMap(([k, v]) => k === 'use' && typeof v === 'object' && v !== null && 'mapping' in v ? [String(v.mapping)] : uses(v));
}
