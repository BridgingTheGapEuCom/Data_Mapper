import type { FormatId } from './adapter';
import { LISTS, OPENAPI_MAPS, SCHEMA_MAPS, type Draft } from './jsonDrafts';
import type { ApiNames } from './openapiNames';
import type { ApiPlaces } from './openapiPlaces';
import { isObject, step, steps } from './read';

// What is around the schemas of a file. The planner of changes and the checks are the same for JSON Schema and OpenAPI.
// All that they have to know about the difference is asked here.

export interface Surround {
  /** Words whose names are free. */ maps: string[];
  /** The last step of this way is the name of a definition, and it can be changed there. */ defines: (way: string[]) => boolean;
  /** Where definitions of the main file are. A new one goes to the first of them. */ lists: (root: unknown, draft: Draft) => string[];
  /** What a place is called in a message. */ called: (file: string, way: string[]) => string;
  /** Only in OpenAPI. */ api?: ApiPlaces; names?: ApiNames;
  /** What the language is called in a message. */ language: string; draft: string;
}
const isDefinition = (way: string[]) => LISTS.includes(way.at(-2)!);
const called = (file: string, way: string[]) => { const i = way.findLastIndex(s => LISTS.includes(s)); return i >= 0 && way[i + 1] !== undefined ? way[i + 1] : way.length ? `${file} ${way.filter(s => s !== 'properties').slice(0, 3).join(' / ')}` : file; };
export const JSON_SCHEMA: Surround = {
  maps: SCHEMA_MAPS, defines: isDefinition, called, language: 'JSON Schema', draft: 'This draft of JSON Schema',
  lists: (root, draft) => { const first = LISTS.find(k => isObject(root) && isObject(root[k])) ?? (draft >= 2019 ? '$defs' : 'definitions'); return [first, ...LISTS.filter(k => k !== first)].map(step); },
};
export function aroundApi(api: ApiPlaces, names?: ApiNames): Surround {
  const { schemas, draft, label } = api.version, list = steps(schemas), inList = (way: string[]) => list.every((s, i) => way[i] === s);
  return {
    maps: OPENAPI_MAPS, api, names, language: label, draft: label, lists: () => [schemas],
    // Only 3.1 has definitions inside of a schema.
    defines: way => (inList(way) && way.length === list.length + 1) || (draft === 2020 && isDefinition(way)),
    called: (file, way) => inList(way) && way.length > list.length && !(draft === 2020 && way.slice(list.length).some(s => LISTS.includes(s))) ? way[list.length] : called(file, way),
  };
}

/** The formats whose originals can be changed. In OpenAPI, the schemas, parameters and headers of one file: the rest is refused with its reason, see "openapiRefuse.ts". */
export const WRITES = new Set<FormatId>(['json-schema', 'openapi']);
