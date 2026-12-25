import { fileName } from '../project';
import type { Definition } from '../formats';
import type { Adapter, Choice, Decisions } from './adapter';
import { draftOf, drafts, LISTS, REMARKS, sameInAll, says, visit, type Draft } from './jsonDrafts';
import { nameAt, Reader } from './jsonRead';
import { write } from './jsonWrite';
import { isObject, step, valueAt } from './read';
import type { Place, Report } from './report';
import type { Sources } from './sources';

// JSON Schema: drafts 4, 6, 7, 2019-09 and 2020-12 are read, and 2020-12 is written.

const text = (x: unknown) => typeof x === 'string' ? x : undefined;
/** The start of a file that only refers to one of its definitions is not a definition of its own. */
const onlyRefers = (v: unknown) => isObject(v) && typeof v.$ref === 'string' && Object.keys(v).every(k => ['$schema', '$id', 'id', '$ref', 'description', ...LISTS, ...REMARKS].includes(k));

function choices(sources: Sources): Choice[] {
  const root = sources.placed.get(sources.main)!.parsed.value;
  if (!isObject(root)) return [];
  const own = says(root) && !onlyRefers(root) ? [{ key: '', label: nameAt({ place: sources.main, pointer: '', value: root }) }] : [];
  return [...own, ...LISTS.flatMap(l => isObject(root[l]) ? Object.keys(root[l]).map(k => ({ key: step(l) + step(k), label: k })) : [])];
}

/** Only the main file is asked about. The others are read like it, unless they say something else. */
function versions(sources: Sources): Choice[] | undefined {
  const silent = [...sources.placed.values()].filter(p => !draftOf(p.parsed.value));
  return draftOf(sources.placed.get(sources.main)!.parsed.value) || silent.every(p => sameInAll(p.parsed.value)) ? undefined : drafts.map(d => ({ key: d.value, label: d.label }));
}

function read(sources: Sources, chosen: Set<string>, report: Report, { version, picked }: Decisions): Definition[] {
  const main = sources.main, root = sources.placed.get(main)!.parsed.value, first = draftOf(root) ?? drafts.find(d => d.value === version)?.draft ?? 2020, all = new Map<string, Draft>();
  for (const [place, { parsed }] of sources.placed) {
    const own = draftOf(parsed.value);
    all.set(place, own ?? first);
    if (!own && place !== main && !sameInAll(parsed.value)) report.note({ outcome: 'approximated', code: 'same-draft', text: 'It does not say which draft it uses. It is read like the main file.', significant: false, at: fileName(place), external: { file: place, pointer: '' } });
  }
  const top = (pointer: string) => ({ place: main, pointer, value: valueAt(root, pointer) }), tops = choices(sources).filter(c => chosen.has(c.key)).map(c => top(c.key));
  const reader = new Reader(sources, report, place => all.get(place)!, picked, new Set(tops.map(t => `${t.place}#${t.pointer}`)));
  tops.forEach(t => reader.definition(t));
  if (onlyRefers(root)) {
    const at: Place = { at: fileName(main), external: { file: main, pointer: '' } }, look = report.look(root as Record<string, unknown>, at);
    look.skip('$schema', '$ref', ...LISTS);
    for (const k of ['$id', 'id']) look.note(k, 'lost', 'address', 'UDM does not keep the address of a schema', false);
    for (const k of ['description', ...REMARKS]) look.note(k, 'lost', 'remark', `UDM has no place for "${k}"`, false);
  }
  reader.run();
  return reader.definitions;
}

export const jsonSchema: Adapter = {
  id: 'json-schema', label: 'JSON Schema', ending: 'schema.json',
  recognises: v => isObject(v) && !('openapi' in v) && !('swagger' in v) && (['$schema', ...LISTS].some(k => Object.hasOwn(v, k)) || says(v)),
  references: v => { const all: string[] = []; visit(v, s => { if (typeof s.$ref === 'string') all.push(s.$ref); }); return all; },
  address: v => isObject(v) ? text(v.$id) ?? text(v.id) : undefined, versions, choices, read, write,
};
