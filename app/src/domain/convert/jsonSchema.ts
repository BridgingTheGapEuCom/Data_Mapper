import { fileName } from '../project';
import type { Adapter, Choice, Decisions, Found } from './adapter';
import { areas, draftOf, drafts, LISTS, references, REMARKS, sameInAll, says } from './jsonDrafts';
import { nameAt, Reader } from './jsonRead';
import { JSON_SCHEMA, writer } from './jsonWrite';
import { isObject, step, valueAt } from './read';
import type { Place, Report } from './report';
import type { Sources } from './sources';

// JSON Schema: drafts 4, 6, 7, 2019-09 and 2020-12 are read, and 2020-12 is written.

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

function read(sources: Sources, chosen: Set<string>, report: Report, { picked, earlier }: Decisions): Found {
  const main = sources.main, root = sources.placed.get(main)!.parsed.value;
  for (const [place, { parsed }] of sources.placed) {
    const own = draftOf(parsed.value);
    if (!own && place !== main && !sameInAll(parsed.value)) report.note({ outcome: 'approximated', code: 'same-draft', text: 'It does not say which draft it uses. It is read like the main file.', significant: false, at: fileName(place), external: { file: place, pointer: '' } });
  }
  const top = (pointer: string) => ({ place: main, pointer, value: valueAt(root, pointer) }), tops = choices(sources).filter(c => chosen.has(c.key)).map(c => top(c.key));
  const reader = new Reader(sources, report, picked, new Set(tops.map(t => `${t.place}#${t.pointer}`)), false, earlier);
  tops.forEach(t => reader.definition(t));
  if (onlyRefers(root)) {
    const at: Place = { at: fileName(main), external: { file: main, pointer: '' } }, look = report.look(root as Record<string, unknown>, at);
    look.skip('$schema', '$ref', ...LISTS);
    for (const k of ['$id', 'id']) look.note(k, 'lost', 'address', 'UDM does not keep the address of a schema', false);
    for (const k of ['description', ...REMARKS]) look.note(k, 'lost', 'remark', `UDM has no place for "${k}"`, false);
  }
  reader.run();
  return { definitions: reader.definitions, origins: reader.origins, owners: reader.owners };
}

export const jsonSchema: Adapter = {
  id: 'json-schema', label: 'JSON Schema', ending: 'schema.json',
  recognises: v => isObject(v) && !('openapi' in v) && !('swagger' in v) && (['$schema', ...LISTS].some(k => Object.hasOwn(v, k)) || says(v)),
  references, versions, choices, read, write: writer(JSON_SCHEMA),
  // A file that does not say its draft is read like the main one.
  areas: (v, main, version) => { const asked = drafts.find(d => d.value === version)?.draft; let first = asked; try { first = draftOf(main) ?? asked; } catch { /* This is said when it is read. */ } return areas(v, first); },
};
