import type { Adapter, Choice, Decisions, Found, Operation } from './adapter';
import { areas, OPENAPI_MAPS, references, REMARKS, type Draft } from './jsonDrafts';
import { READING, Reader, type Remarks } from './jsonRead';
import { OPENAPI, writer } from './jsonWrite';
import { isObject, step, steps } from './read';
import { Blocked, Stop, type Look, type Place, type Report } from './report';
import type { Sources, Target } from './sources';

// OpenAPI 2.0, 3.0 and 3.1. Its schemas are read by the reader of JSON Schema, with the rules of their version. What is
// added here is around them: the operations, with their parameters, headers and contents.

type Json = Record<string, unknown>;
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const text = (x: unknown) => typeof x === 'string' && x.trim() ? x.trim() : undefined;
const object = (x: unknown): Json => isObject(x) ? x : {};

function versionOf(v: unknown): { draft: Draft; label: string } {
  const { openapi, swagger } = object(v), said = openapi ?? swagger;
  // YAML reads 2.0 as a number, and it is still clear. 3.0 without the last part could be anything.
  if (swagger === '2.0' || swagger === 2) return { draft: 2, label: 'OpenAPI 2.0' };
  const found = typeof openapi === 'string' && /^3\.([01])\.\d+(-.*)?$/.exec(openapi);
  if (!found) throw new Stop('version', `This is OpenAPI ${typeof said === 'string' ? said : JSON.stringify(said)}. Versions 2.0, 3.0 and 3.1 can be read.`);
  return found[1] === '0' ? { draft: 3, label: 'OpenAPI 3.0' } : { draft: 2020, label: 'OpenAPI 3.1' };
}
const schemasAt = (draft: Draft) => draft === 2 ? '/definitions' : '/components/schemas';

/** What is really there, behind references. "description" is what the first reference says about it, which counts more. */
function real(sources: Sources, t: Target): Target & { description?: string } {
  const seen = new Set<string>();
  let description: string | undefined;
  for (let x = t; ; ) {
    const ref = object(x.value).$ref;
    if (typeof ref !== 'string') return { ...x, description };
    const key = `${x.place}#${x.pointer}`;
    if (seen.has(key)) throw new Blocked('circle', 'Its references lead back to itself');
    seen.add(key); description ??= text(object(x.value).description);
    x = sources.target(x.place, x.pointer, ref);
  }
}
const inside = (t: Target, ...way: string[]): Target => way.reduce((x, k) => ({ place: x.place, pointer: x.pointer + step(k), value: object(x.value)[k] }), t);

interface Offered { key: string; method: string; address: string; item: Target; operation: Target; }
function* operations(sources: Sources): Generator<Offered> {
  const main = sources.placed.get(sources.main)!.parsed.value, paths = { place: sources.main, pointer: '/paths', value: object(main).paths };
  for (const address of Object.keys(object(paths.value)).filter(p => p.startsWith('/'))) {
    let item: Target;
    // A path that leads nowhere is offered too, so that it can be named when it is chosen.
    try { item = real(sources, inside(paths, address)); } catch (e) { if (!(e instanceof Blocked)) throw e; yield { key: `/paths${step(address)}`, method: '', address, item: inside(paths, address), operation: inside(paths, address) }; continue; }
    for (const [method, o] of Object.entries(object(item.value))) if (METHODS.includes(method) && isObject(o)) yield { key: `/paths${step(address)}${step(method)}`, method: method.toUpperCase(), address, item, operation: inside(item, method) };
  }
}

function choices(sources: Sources): Choice[] {
  const main = sources.placed.get(sources.main)!.parsed.value, { draft } = versionOf(main), at = schemasAt(draft), schemas = steps(at).reduce<unknown>((x, k) => object(x)[k], main);
  return [...[...operations(sources)].map(o => ({ key: o.key, label: `${o.method} ${o.address}`.trim() })), ...Object.keys(object(schemas)).map(k => ({ key: at + step(k), label: k }))];
}

const JSON_TYPE = /^(application|text)\/([^;\s]*\+)?json\s*(;|$)/i, XML_TYPE = /^(application|text)\/([^;\s]*\+)?xml\s*(;|$)/i, ANY_TYPE = /^(\*|application)\/\*\s*(;|$)/;

function read(sources: Sources, chosen: Set<string>, report: Report, { picked, reading }: Decisions): Found {
  const main = sources.main, root = sources.placed.get(main)!.parsed.value as Json, { draft } = versionOf(root), old = draft === 2, tops = new Set<string>(), seen = new Set<string>();
  const reader = new Reader(sources, report, picked, tops, true, reading), base: Target = { place: main, pointer: '', value: root }, done: Operation[] = [];
  const placeOf = (t: Target, at: string): Place => ({ at, external: { file: t.place, pointer: t.pointer } });
  /** Each object is looked at once, however often it is used. */
  const once = (t: Target, at: string, dealt: string[], action: (look: Look) => void = () => {}) => {
    const key = `${t.place}#${t.pointer}`;
    if (!isObject(t.value) || seen.has(key)) return;
    seen.add(key);
    const look = report.look(t.value, placeOf(t, at));
    look.skip('$ref', ...dealt);
    action(look);
    for (const k of ['description', 'externalDocs', 'tags', ...REMARKS]) look.note(k, 'lost', 'remark', `UDM has no place for "${k}"`, false);
    for (const k of ['security', 'servers', 'callbacks', 'links', 'webhooks', 'host', 'basePath', 'schemes', 'securityDefinitions']) look.note(k, 'lost', 'not-offered', `"${k}" is not taken over`, false);
    for (const k of look.rest().filter(k => k.startsWith('x-'))) look.note(k, 'lost', 'extension', `"${k}" is an addition to the standard`, false);
  };
  /** The name that something has in the file, if it is there to be used in several places. */
  const shared = (t: Target) => { const way = steps(t.pointer); return (way.length === 3 && way[0] === 'components') || (way.length === 2 && ['parameters', 'responses'].includes(way[0])) ? way.at(-1) : undefined; };

  /** The definition for what a message contains. Nothing if there is nothing that can be mapped. */
  const payload = (schema: Target, name: string): string | undefined => {
    if (schema.value === undefined) return undefined;
    // A reference is the definition itself. With something beside it, it is one of its own.
    if (isObject(schema.value) && typeof schema.value.$ref === 'string' && (draft <= 7 || Object.keys(schema.value).length === 1)) return reader.message(sources.target(schema.place, schema.pointer, schema.value.$ref));
    return reader.message(schema, name);
  };
  /** The content in JSON or XML. */
  const content = (holder: Target, name: string, at: string): string | undefined => {
    const all = inside(holder, 'content'), types = Object.keys(object(all.value)), lost = (code: string, says: string, significant: boolean) => report.note({ outcome: 'lost', code, text: says, significant, ...placeOf(all, at) });
    const order = [JSON_TYPE, ANY_TYPE, XML_TYPE].flatMap(r => types.filter(t => r.test(t))), [first] = order, schema = (t: string) => inside(all, t, 'schema');
    if (!types.length) return undefined;
    if (!first) { lost('content', `Its content is ${types.join(', ')}. Only JSON and XML can be mapped.`, true); return undefined; }
    const others = types.filter(t => t !== first && (!order.includes(t) || JSON.stringify(schema(t).value) !== JSON.stringify(schema(first).value)));
    if (others.length) lost('other-content', `Only ${first} is taken over. It can also be ${others.join(', ')}.`, others.some(t => order.includes(t)));
    once(inside(all, first), at, ['schema'], look => look.note('encoding', 'lost', 'style', 'How a value is written is not kept', false));
    if (schema(first).value === undefined) lost('content', 'It does not say what its content is', true);
    return payload(schema(first), name);
  };
  /** One object for the parameters of one kind, or for headers. */
  const group = (at: Target, from: Target, name: string, label: string, all: { name: string; required: boolean; source: Target & { description?: string }; /** Where its name is, if that is somewhere else. */ key?: Target }[]): string | undefined => {
    if (!all.length) return undefined;
    return reader.parameters(at, name, all.map(p => {
      const { source } = p, value = object(source.value), where = `${label} / ${p.name}`;
      let schema = inside(source, 'schema');
      const remarks: Remarks = {}, takes: string[] = [];
      if (old) {
        // Here, a parameter is a schema itself, with some more properties.
        const { name: _, in: _in, required: _r, description: _d, ...rest } = value;
        schema = { ...source, value: rest };
        for (const k of Object.keys(rest).filter(k => k.startsWith('x-'))) delete rest[k];
        once(source, where, ['name', 'in', 'required', 'description', ...Object.keys(rest)]);
      } else {
        if (isObject(value.content)) {
          const [type] = Object.keys(value.content);
          schema = inside(source, 'content', type, 'schema');
          report.note({ outcome: 'approximated', code: 'in-text', text: `It is a text that contains ${type}. Here it is what this text says.`, significant: false, ...placeOf(source, where) });
        }
        if ((reading ?? READING) > 4) {
          // A parameter says itself what a schema says about a field.
          const named = isObject(value.examples) ? Object.values(value.examples) : [], values = named.flatMap(x => isObject(x) && 'value' in x ? [x.value] : []);
          if (named.length && values.length === named.length) { remarks.examples = values; takes.push('examples'); } else if ('example' in value) { remarks.examples = [value.example]; takes.push('example'); }
          if (typeof value.deprecated === 'boolean') { takes.push('deprecated'); if (value.deprecated) remarks.deprecated = true; }
        }
        once(source, where, ['name', 'in', 'required', 'description', 'schema', 'content'], look => { look.take(...takes); for (const k of ['style', 'explode', 'allowReserved', 'allowEmptyValue']) look.note(k, 'lost', 'style', 'How a value is written is not kept', false); });
      }
      return { name: p.name, required: p.required, remarks, description: source.description ?? text(value.description), schema: schema.value ?? {}, place: schema.place, pointer: schema.pointer, from: p.key ?? source };
    }), from);
  };
  const headers = (of: Target, name: string, label: string) => {
    const all = inside(of, 'headers');
    // The standard says that this one is described by the content.
    return group(all, all, name, label, Object.keys(object(all.value)).filter(n => !/^content-type$/i.test(n)).map(n => { const key = inside(all, n), source = real(sources, key); return { name: n, required: object(source.value).required === true, source, key }; }));
  };

  function operation({ key, method, address, item, operation: t }: Offered) {
    const o = object(t.value), label = `${method} ${address}`, called = text(o.operationId) ?? label, messages: Operation['messages'] = [];
    const lost = (at: Target, code: string, says: string, significant = true) => report.note({ outcome: 'lost', code, text: says, significant, ...placeOf(at, label) });
    // The parameters of the path count for each operation, unless it has its own with the same name.
    const list = [item, t].flatMap(x => { const l = inside(x, 'parameters'); return Array.isArray(l.value) ? l.value.map((value, i) => real(sources, { place: l.place, pointer: `${l.pointer}/${i}`, value })) : []; });
    const parameters = [...new Map(list.map(p => [`${object(p.value).in} ${object(p.value).name}`, p])).values()], body = old ? parameters.find(p => object(p.value).in === 'body') : o.requestBody === undefined ? undefined : real(sources, inside(t, 'requestBody'));
    const parts: { kind: string; definition: string }[] = [], add = (to: typeof parts, kind: string, definition: string | undefined) => { if (definition !== undefined) to.push({ kind, definition }); };
    const named = (where: string) => parameters.filter(p => object(p.value).in === where && typeof object(p.value).name === 'string').map(p => ({ name: object(p.value).name as string, required: where === 'path' || object(p.value).required === true, source: p }));
    for (const [where, kind, name] of [['path', 'pathParameters', 'path'], ['query', 'queryParameters', 'query'], ['header', 'headers', 'headers']] as const) {
      const ignored = (n: string) => where === 'header' && !old && /^(accept|content-type|authorization)$/i.test(n), all = named(where);
      for (const p of all.filter(p => ignored(p.name))) { lost(p.source, 'ignored-header', `OpenAPI does not count "${p.name}" as a parameter`, false); once(p.source, label, Object.keys(object(p.source.value))); }
      add(parts, kind, group({ ...inside(t, 'parameters'), pointer: `${t.pointer}/parameters?${name}` }, t, `${called} ${name}`, `${label} / ${name}`, all.filter(p => !ignored(p.name))));
    }
    for (const p of parameters) {
      const { in: where, name } = object(p.value);
      if (where === 'cookie') lost(p, 'cookie', `The cookie "${name}" is not taken over`);
      else if (where === 'formData') lost(p, 'content', `"${name}" is a field of a form. Only JSON and XML can be mapped.`);
      else if (!['path', 'query', 'header', 'body'].includes(where as string)) throw new Blocked('not-understood', `A parameter is in ${JSON.stringify(where)}, which is not known`);
    }
    /** In 2.0, the types of all contents are said once. */
    const usable = (k: 'consumes' | 'produces', at: Target, there: boolean) => {
      const types = [o[k] ?? root[k]].flat().filter(x => typeof x === 'string'), ok = !types.length || types.some(x => JSON_TYPE.test(x) || XML_TYPE.test(x) || ANY_TYPE.test(x));
      if (!ok && there) lost(at, 'content', `Its content is ${types.join(', ')}. Only JSON and XML can be mapped.`);
      return ok;
    };
    if (body) {
      const name = `${shared(body) ?? called} request`;
      if (old) { once(body, label, ['name', 'in', 'required', 'schema']); if (usable('consumes', body, true)) add(parts, 'payload', payload(inside(body, 'schema'), name)); } else { once(body, label, ['content', 'required']); add(parts, 'payload', content(body, name, `${label} / request`)); }
      if (object(body.value).required !== true) lost(body, 'optional-body', 'The content of the request can be left out. This cannot be said here.', false);
    }
    messages.push({ kind: 'request', parts });
    const responses = inside(t, 'responses');
    for (const status of Object.keys(object(responses.value)).filter(s => !s.startsWith('x-'))) {
      const r = real(sources, inside(responses, status)), own: typeof parts = [], who = shared(r) ?? `${called} ${status}`, at = `${label} / ${status}`, schema = inside(r, 'schema'), file = old && object(schema.value).type === 'file';
      once(r, at, ['description', 'headers', 'content', ...old ? ['schema'] : []]);
      add(own, 'headers', headers(r, `${who} headers`, `${at} / headers`));
      if (file) report.note({ outcome: 'lost', code: 'content', text: 'Its content is a file. Only JSON and XML can be mapped.', significant: true, ...placeOf(schema, at) });
      else add(own, 'payload', old ? usable('produces', r, schema.value !== undefined) ? payload(schema, `${who} response`) : undefined : content(r, `${who} response`, at));
      const description = r.description ?? text(object(r.value).description);
      messages.push({ kind: /^[123]/.test(status) ? 'response' : 'error', status, ...description && { description }, parts: own });
    }
    once(item, address, [...METHODS, 'parameters', 'summary']);
    once(t, label, ['operationId', 'summary', 'parameters', 'requestBody', 'responses', 'consumes', 'produces']);
    done.push({ key, name: text(o.summary) ?? called, method, address, messages });
  }

  const at = schemasAt(draft);
  for (const o of operations(sources)) if (chosen.has(o.key)) report.attempt(placeOf(o.operation, `${o.method} ${o.address}`.trim()), () => { if (!o.method) real(sources, o.item); else operation(o); });
  for (const key of chosen) if (key.startsWith(`${at}/`)) reader.message({ ...base, pointer: key, value: steps(key).reduce<unknown>((x, k) => object(x)[k], root) });
  once(base, 'The file', ['openapi', 'swagger', 'info', 'paths', 'components', 'definitions', 'parameters', 'responses', 'consumes', 'produces', 'jsonSchemaDialect', '$self']);
  once(inside(base, 'components'), 'The file', ['schemas', 'parameters', 'responses', 'requestBodies', 'headers', 'examples', 'links', 'callbacks', 'pathItems', 'securitySchemes']);
  reader.run();
  return { definitions: reader.definitions, origins: reader.origins, operations: done };
}

export const openapi: Adapter = {
  id: 'openapi', label: 'OpenAPI', ending: 'openapi.json', called: v => versionOf(v).label,
  recognises: v => isObject(v) && ('openapi' in v || 'swagger' in v),
  references: v => references(v, OPENAPI_MAPS), versions: () => undefined, choices, read, write: writer(OPENAPI),
  areas: (v, main) => {
    const { draft } = versionOf(main), { jsonSchemaDialect: own } = object(main);
    // Another dialect is only known if it is one of the drafts.
    if (draft === 2020 && own !== undefined) { const [area] = areas({ $schema: own }); if (area.unknown) throw new Stop('draft', `"jsonSchemaDialect" is ${JSON.stringify(own)}, which is not known`); return areas(v, area.draft, OPENAPI_MAPS); }
    return areas(v, draft, OPENAPI_MAPS);
  },
};
