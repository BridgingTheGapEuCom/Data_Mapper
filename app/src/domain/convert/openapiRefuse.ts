import type { Definition } from '../formats';
import { allParts } from '../project';
import type { Change } from './companion';
import { shapeOf } from './jsonReach';
import { ApiPlaces, METHODS, type At } from './openapiPlaces';
import { isObject, steps, valueAt } from './read';
import type { Sources } from './sources';
import type { Row } from './update';

// Why a change is not written into an OpenAPI file. Nothing is written yet (see "WRITES"). But some changes never will be,
// and the architect should know now which ones these are, and why. A reason is only given if it is certain.

interface Known { sources: Sources; /** The places of the import, by the ID. */ links: Record<string, At[]>; was: Definition[]; now: Definition[] }
type Group = 'path' | 'query' | 'header';

export function refusals(changes: Change[], known: Known): Row[] {
  const { sources, links, was, now } = known, api = new ApiPlaces(sources), { version } = api, before = new Map(was.map(d => [d.id, d])), after = new Map(now.map(d => [d.id, d]));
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
  return changes.map((c): Row => {
    const [x, y] = [old.get(c.id), next.get(c.id)], d = (y ?? x)?.d ?? after.get(c.id) ?? before.get(c.id), [at] = links[c.id] ?? (d && links[d.id]) ?? [], reasons: { text: string; at?: At }[] = [], no = (text: string, place = at) => reasons.push({ text, at: place });
    const [a, b] = [shapeOf(before, x?.e.type, x ? undefined : before.get(c.id)), shapeOf(after, y?.e.type, y ? undefined : after.get(c.id))], kind = d && group(d);
    // ---- parameters ----
    if (kind && x === undefined && y) no(`Adding a ${kind === 'header' ? 'header' : 'parameter'} changes how the API is called. This has to be done in the original`);
    else if (kind && x && !y) no(`Taking a ${kind === 'header' ? 'header' : 'parameter'} out changes how the API is called. This has to be done in the original`);
    else if (kind && x && y) {
      if (kind === 'path' && x.e.name !== y.e.name) no(`"${x.e.name}" is a part of the address too, and other operations of this address can have it. So it cannot get another name here`);
      if (kind === 'path' && x.e.required && !y.e.required) no('A path parameter is always required');
      if (a.form !== b.form && (b.form === 'list' || b.form === 'object')) no(`For a ${kind === 'header' ? 'header' : 'parameter'} that is ${b.form === 'list' ? 'a list' : 'an object'}, the original also has to say how it is written in the call. UDM does not know this`);
    }
    // ---- names that are not in the original ----
    const [m, n] = [before.get(c.id), after.get(c.id)];
    if (m?.name && n?.name && m.name !== n.name && at && !(api.occurrence(at)?.role === 'named')) no('The original has no name for this. The application made its name from the place');
    // ---- what the version cannot say ----
    if (version.nulls === 'no' && ((y?.e.nullable && !x?.e.nullable) || (b.nulls && !a.nulls))) no(`${version.label} cannot say that a value can be null`);
    if (!version.kinds && b.form === 'union' && a.form !== 'union') no(`${version.label} cannot say that a value can be of several kinds`);
    if (!version.deprecated && y?.e.deprecated && !x?.e.deprecated) no(`${version.label} cannot say that a field is deprecated`);
    if (!version.examples && !kind && (y?.e.examples?.length ?? 0) > 1 && JSON.stringify(x?.e.examples) !== JSON.stringify(y?.e.examples)) no(`${version.label} has a place for only one example`);
    const names = (all: Map<string, Definition>) => { const o = d && all.get(d.id)?.type; return o && 'object' in o && o.object.entries ? JSON.stringify([...shapeOf(all, o.object.entries.key.type).limits]) : '[]'; };
    if (!version.nameRules && names(after) !== '[]' && names(after) !== names(before)) no(`${version.label} has no rule for the names of fields`);
    // ---- everything else could be written, but not yet ----
    if (!reasons.length) {
      const role = at && api.occurrence(at)?.role, twice = at ? api.beside(at).filter(o => o.how === 'copy') : [];
      if (!at) no('It is not known where this belongs in the original, so nothing can be written there');
      else if (at.file !== sources.main) no(`It is in "${at.file}". Changing another file of an API is not possible yet`);
      else if (twice.length) no(`The original describes this content twice, for ${api.occurrence(at)!.media} and for ${twice.map(o => o.media).join(', ')}. It has to be decided which of them changes, and this is not possible yet`);
      else no(`Changing ${kind ? kind === 'header' ? 'a header' : 'a parameter' : role === 'parameter' ? 'a parameter' : role === 'header' ? 'a header' : role === 'request' ? 'the content of a request' : role === 'response' ? 'the content of a response' : 'a named schema'} in an OpenAPI file is not possible yet`);
    }
    return { ...c, state: 'unsupported', reasons: reasons.map(({ text, at: p }) => ({ text, ...p && { file: p.file, line: line(p) } })), notes: [] };
  });
}
