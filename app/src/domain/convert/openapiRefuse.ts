import type { Definition } from '../formats';
import { allParts } from '../project';
import type { Change } from './companion';
import { shapeOf } from './jsonReach';
import { ApiPlaces, METHODS, type At } from './openapiPlaces';
import { isObject, steps, valueAt } from './read';
import type { Sources } from './sources';
import type { Row } from './update';

// Why a change is not written into an OpenAPI file. Only the schemas, parameters and headers
// that are there can be changed, in all files of the import. Some of the other changes never will be, and the architect should know which ones these are, and why. A reason is only given if it is certain.

interface Known { sources: Sources; /** The places of the import, by the ID. */ links: Record<string, At[]>; was: Definition[]; now: Definition[] }
type Group = 'path' | 'query' | 'header';

/** The changes that cannot be planned. The others are left out. */
export function refusals(changes: Change[], known: Known, api: ApiPlaces): Row[] {
  const { sources, links, was, now } = known, { version } = api, before = new Map(was.map(d => [d.id, d])), after = new Map(now.map(d => [d.id, d]));
  const value = (p: At) => valueAt(sources.placed.get(p.file)?.parsed.value, p.pointer), line = (p: At) => sources.placed.get(p.file)?.parsed.line(p.pointer), partsOf = (all: Definition[]) => new Map(all.flatMap(d => allParts(d.type).map(e => [e.id, { e, d }] as const))), [old, next] = [partsOf(was), partsOf(now)];
  /** What kind of parameters this definition has. Nothing if it is a schema. */
  const group = (d: Definition): Group | undefined => {
    const [at] = links[d.id] ?? [], last = at && steps(at.pointer).at(-1)!;
    if (!at || api.occurrence(at)) return undefined;
    if (last === 'headers') return 'header';
    if (!METHODS.includes(last)) return undefined;
    // Read from the original: all of its parameters are of one kind.
    const kinds = new Set(allParts((before.get(d.id) ?? d).type).flatMap(e => links[e.id]?.slice(0, 1) ?? []).map(p => { const v = value(p); return isObject(v) ? v.in : undefined; }));
    const [kind] = kinds;
    return kinds.size === 1 && (kind === 'path' || kind === 'query' || kind === 'header') ? kind : undefined;
  };
  /** The place of the nearest thing around it that the original has. Something new has none of its own. */
  const home = (id: string): At | undefined => {
    for (const all of [now, was]) for (let at: string | undefined = id, n = 0; at !== undefined && n < 100; n++) {
      if (links[at]?.[0]) return links[at][0];
      const here: string = at, d = all.find(d => allParts(d.type).some(e => e.id === here)), self = all.find(d => d.id === here);
      at = d?.id ?? (self && !self.name ? all.flatMap(d => allParts(d.type)).find(e => JSON.stringify(e.type).includes(`"definition":${JSON.stringify(here)}`))?.id : undefined);
    }
    return undefined;
  };
  return changes.map((c): Row => {
    const [x, y] = [old.get(c.id), next.get(c.id)], d = (y ?? x)?.d ?? after.get(c.id) ?? before.get(c.id), at = links[c.id]?.[0] ?? home(c.id), reasons: { text: string; at?: At }[] = [], no = (text: string, place = at) => reasons.push({ text, at: place });
    // A file can say that it uses a draft of JSON Schema. Then the rules of this draft hold in it, and the planner knows them.
    const own = !at || sources.areaOf(at.file, at.pointer).draft === version.draft;
    if (api.mixed) no(`${api.mixed} is an API of another version. By which rules its parts are read depends on who reads them`, { file: api.mixed, pointer: '' });
    const [a, b] = [shapeOf(before, x?.e.type, x ? undefined : before.get(c.id)), shapeOf(after, y?.e.type, y ? undefined : after.get(c.id))], kind = d && group(d);
    // ---- parameters ----
    if (kind && x === undefined && y) no(`Adding a ${kind === 'header' ? 'header' : 'parameter'} changes how the API is called. This has to be done in the original`);
    else if (kind && x && !y) no(`Taking a ${kind === 'header' ? 'header' : 'parameter'} out changes how the API is called. This has to be done in the original`);
    else if (kind && x && y) {
      if (kind === 'path' && x.e.name !== y.e.name) no(`"${x.e.name}" is a part of the address too, and other operations of this address can have it. So it cannot get another name here`);
      if (kind === 'path' && x.e.required && !y.e.required) no('A path parameter is always required');
      if (a.form !== b.form && (b.form === 'list' || b.form === 'object')) no(`For a ${kind === 'header' ? 'header' : 'parameter'} that is ${b.form === 'list' ? 'a list' : 'an object'}, the original also has to say how it is written in the call. UDM does not know this`);
    }
    else if (kind && !x && !y && before.get(c.id)?.name === after.get(c.id)?.name) no('The application made this object from the single parameters or headers of the original. The original itself has nothing for all of them together');
    // ---- names that are not in the original ----
    const [m, n] = [before.get(c.id), after.get(c.id)];
    if (m?.name && n?.name && m.name !== n.name && at && !(api.occurrence(at)?.role === 'named')) no('The original has no name for this. The application made its name from the place');
    if (m && !n && at && ['request', 'response'].includes(api.occurrence(at)?.role ?? '') && !(d && x)) no(`This is the content of a ${api.occurrence(at)!.role} of the API. Taking it out has to be done in the original`);
    // ---- what the version cannot say ----
    if (own && version.nulls === 'no' && ((y?.e.nullable && !x?.e.nullable && b.builtin !== 'any') || (b.nulls && !a.nulls))) no(`${version.label} cannot say that a value can be null`);
    if (own && !version.kinds && b.form === 'union' && a.form !== 'union') no(`${version.label} cannot say that a value can be of several kinds`);
    if (own && !version.deprecated && y?.e.deprecated && !x?.e.deprecated) no(`${version.label} cannot say that a field is deprecated`);
    if (own && !version.examples && !kind && (y?.e.examples?.length ?? 0) > 1 && JSON.stringify(x?.e.examples) !== JSON.stringify(y?.e.examples)) no(`${version.label} has a place for only one example`);
    const names = (all: Map<string, Definition>) => { const o = d && all.get(d.id)?.type; return o && 'object' in o && o.object.entries ? JSON.stringify([...shapeOf(all, o.object.entries.key.type).limits]) : '[]'; };
    if (own && !version.nameRules && names(after) !== '[]' && names(after) !== names(before)) no(`${version.label} has no rule for the names of fields`);
    // ---- the place ----
    if (!reasons.length) {
      const role = at && api.occurrence(at)?.role, schema = role !== undefined || (at !== undefined && api.isPart(at) && (kind !== undefined || !d?.name));
      if (!at && !(after.get(c.id)?.name && !before.has(c.id))) no('It is not known where this belongs in the original, so nothing can be written there');
      else if (at && schema) return { ...c, state: 'updated', reasons: [], notes: [] };
      else if (at) no('This part of an OpenAPI file cannot be changed');
    }
    return { ...c, state: 'unsupported', reasons: reasons.map(({ text, at: p }) => ({ text, ...p && { file: p.file, line: line(p) } })), notes: [] };
  }).filter(r => r.reasons.length);
}
