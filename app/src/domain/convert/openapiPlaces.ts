import { LISTS, means, OPENAPI_MAPS, references, visit } from './jsonDrafts';
import { plain } from './jsonKept';
import { isObject, step, steps, valueAt } from './read';
import { Blocked, Stop } from './report';
import type { Sources } from './sources';

// Where the schemas are in an OpenAPI file, and which operations use them. The import only follows what it takes over. A
// change has to know every use: also in callbacks, in forms, and in operations that nobody chose. Nothing is changed here.

type Json = Record<string, unknown>;
export interface At { file: string; pointer: string }
export const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const keyOf = (p: At) => `${p.file}#${p.pointer}`, under = (p: At, ...way: string[]): At => ({ file: p.file, pointer: p.pointer + way.map(step).join('') });
const object = (x: unknown): Json => isObject(x) ? x : {}, own = (o: unknown, k: string) => isObject(o) && Object.hasOwn(o, k);

/** What a version can say about a schema. The three versions are three languages, and none of them is only an older form of another. */
export interface ApiVersion {
  draft: 2 | 3 | 2020; label: string;
  /** Where the named schemas are. */ schemas: string;
  /** How it says that a value can be null. */ nulls: 'no' | 'nullable' | 'type';
  /** "oneOf" and "anyOf". */ kinds: boolean;
  /** Fields can be marked as deprecated. */ deprecated: boolean;
  /** A field can have more than one example. */ examples: boolean;
  /** A rule for the names of fields that are not listed. */ nameRules: boolean;
}
const VERSIONS: Record<'2' | '3.0' | '3.1', ApiVersion> = {
  2: { draft: 2, label: 'OpenAPI 2.0', schemas: '/definitions', nulls: 'no', kinds: false, deprecated: false, examples: false, nameRules: false },
  '3.0': { draft: 3, label: 'OpenAPI 3.0', schemas: '/components/schemas', nulls: 'nullable', kinds: true, deprecated: true, examples: false, nameRules: false },
  '3.1': { draft: 2020, label: 'OpenAPI 3.1', schemas: '/components/schemas', nulls: 'type', kinds: true, deprecated: true, examples: true, nameRules: true },
};
export function versionOf(v: unknown): ApiVersion {
  const { openapi, swagger } = object(v), said = openapi ?? swagger;
  // YAML reads 2.0 as a number, and it is still clear. 3.0 without the last part could be anything.
  if (swagger === '2.0' || swagger === 2) return VERSIONS[2];
  const found = typeof openapi === 'string' && /^3\.([01])\.\d+(-.*)?$/.exec(openapi);
  if (!found) throw new Stop('version', `This is OpenAPI ${typeof said === 'string' ? said : JSON.stringify(said)}. Versions 2.0, 3.0 and 3.1 can be read.`);
  return VERSIONS[found[1] === '0' ? '3.0' : '3.1'];
}

export const JSON_TYPE = /^(application|text)\/([^;\s]*\+)?json\s*(;|$)/i, XML_TYPE = /^(application|text)\/([^;\s]*\+)?xml\s*(;|$)/i, ANY_TYPE = /^(\*|application)\/\*\s*(;|$)/;
/** The types of content that can be mapped. The import takes the first one. */
export const usable = (types: string[]) => [JSON_TYPE, ANY_TYPE, XML_TYPE].flatMap(r => types.filter(t => r.test(t)));
/** OpenAPI 3 does not count these as parameters. */
export const IGNORED_HEADER = /^(accept|content-type|authorization)$/i;

type Kind = 'root' | 'components' | 'paths' | 'item' | 'operation' | 'responses' | 'response' | 'body' | 'parameter' | 'header' | 'content' | 'media' | 'encoding' | 'callback' | 'schema';
/** What a word leads to. "map": names that are free. "list": entries. */
type Slot = [Kind, ('map' | 'list')?];
const NEW: Partial<Record<Kind, Record<string, Slot>>> = {
  root: { paths: ['paths'], components: ['components'] },
  components: { schemas: ['schema', 'map'], responses: ['response', 'map'], parameters: ['parameter', 'map'], requestBodies: ['body', 'map'], headers: ['header', 'map'], callbacks: ['callback', 'map'] },
  item: { parameters: ['parameter', 'list'], ...Object.fromEntries(METHODS.map(m => [m, ['operation']])) },
  operation: { parameters: ['parameter', 'list'], requestBody: ['body'], responses: ['responses'], callbacks: ['callback', 'map'] },
  response: { headers: ['header', 'map'], content: ['content'] }, body: { content: ['content'] },
  parameter: { schema: ['schema'], content: ['content'] }, header: { schema: ['schema'], content: ['content'] },
  media: { schema: ['schema'], encoding: ['encoding', 'map'] }, encoding: { headers: ['header', 'map'] },
};
const SLOTS: Record<ApiVersion['draft'], typeof NEW> = {
  2: {
    root: { paths: ['paths'], definitions: ['schema', 'map'], parameters: ['parameter', 'map'], responses: ['response', 'map'] },
    item: Object.fromEntries(Object.entries(NEW.item!).filter(([k]) => k !== 'trace')), operation: { parameters: ['parameter', 'list'], responses: ['responses'] },
    response: { schema: ['schema'], headers: ['header', 'map'] }, parameter: { schema: ['schema'] },
  },
  3: NEW,
  2020: { ...NEW, root: { ...NEW.root, webhooks: ['item', 'map'] }, components: { ...NEW.components, pathItems: ['item', 'map'] } },
};
/** In these, every name leads to the same. */
const EVERY: Partial<Record<Kind, { kind: Kind; names: (n: string) => boolean }>> = {
  paths: { kind: 'item', names: n => n.startsWith('/') }, responses: { kind: 'response', names: n => !n.startsWith('x-') }, callback: { kind: 'item', names: n => !n.startsWith('x-') }, content: { kind: 'media', names: () => true },
};

/** What a schema is for. "named": it has a name, and others refer to it. */
export type Role = 'named' | 'request' | 'response' | 'parameter' | 'header';
/** A place that has a schema. Two places are always two occurrences, also if they say the same. */
export interface Occurrence extends At { role: Role; /** In 2.0, a parameter and a header are the schema themselves. */ itself?: true; /** The content that it belongs to, and its type. */ content?: At; media?: string }
/** An operation that a schema reaches, and how. */
export interface ApiUse {
  /** The schema of the operation that leads there. */ at: At; line?: number;
  /** As the import names the operation. Missing for a callback and a webhook. */ key?: string;
  method: string; address: string; part: 'request' | 'response' | 'path' | 'query' | 'header' | 'cookie' | 'form' | 'response header';
  status?: string; media?: string; /** The name of the parameter or the header. */ name?: string;
  /** Such as: callback "done" of POST /orders. */ inside?: string;
  /** A shared part of the file on the way, such as "Problem". */ over?: string;
  /** The import takes this part, if its operation is chosen. */ taken: boolean;
  /** In 2.0, one schema is for all types of content. These are the ones of the operation. */ types?: string[];
}
type Context = Omit<ApiUse, 'at' | 'line'>;
/** A parameter as one operation has it. "entry" is its place in the list, and "at" is where it really stands. */
export interface ApiParameter { where: string; name: string; entry: At; at: At }
/** An operation with its parameters. "hidden" are the ones of the address that it has in a form of its own. */
export interface ApiCall { at: At; method: string; address: string; inside?: string; id?: string; parameters: ApiParameter[]; hidden: ApiParameter[] }
/** How a value is written in a call: a single one, a list or an object. OpenAPI has other rules for each of them. */
interface Wire { any?: true; empty?: true; simple?: true; list?: Wire; object?: 'flat' | 'nested' }
const START: Context = { method: '', address: '', part: 'request', taken: false };
export const useText = (u: ApiUse) => `${u.inside ? `${u.inside}: ` : ''}${u.method} ${u.address}, ${['path', 'query', 'header', 'cookie', 'form'].includes(u.part) ? `${{ path: 'path parameter', query: 'query parameter', header: 'header', cookie: 'cookie', form: 'form field' }[u.part as string]} ${u.name}` : `${u.part === 'request' ? 'request' : `response ${u.status}`}${u.part === 'response header' || u.name !== undefined ? `, header ${u.name}` : ''}`}${u.media ? ` (${u.media})` : ''}`;

/** How many operations these are. One can use a schema several times. */
export const operationsOf = (uses: ApiUse[]) => new Set(uses.map(u => `${u.inside ?? ''} ${u.method} ${u.address}`)).size;

/** What a name of a named schema may contain in OpenAPI 3. */
export const COMPONENT = /^[\w.-]+$/;

/** What a change of a place reaches. */
export interface Reached {
  uses: ApiUse[];
  /** The places with a schema that get it, without the operations. */ occurrences: Occurrence[];
  /** References to it from parts that are not understood, such as an extension. */ elsewhere: (At & { line?: number })[];
  /** What nobody can follow, so that the list may not be complete. */ unsure: string[];
}
/** The same message in another type of content. */
export interface Beside { at: At; media: string; /** "reference": both refer to one schema. "copy": it is written twice. "different": it has other rules. */ how: 'reference' | 'copy' | 'different' }

export class ApiPlaces {
  readonly version: ApiVersion;
  readonly occurrences = new Map<string, Occurrence>();
  /** Every operation with its parts, in words. After a change, this has to be the same. */
  get outline() { return this.outlineWith(new Map()); }
  private readonly lines: { text: string; end?: string; key?: string; where?: string; name?: string; required?: boolean }[] = [];
  /** Every operation with its own parameters, also the ones of callbacks and webhooks. */
  readonly calls: ApiCall[] = [];
  /** Who uses a parameter or a header: by its place, and by the places of the references that lead to it. */
  private readonly partUses = new Map<string, ApiUse[]>();
  private readonly uses = new Map<string, ApiUse[]>();
  private readonly containers = new Set<string>();
  /** From a schema to what leads to it. "by": a field decides that a message is of this kind, and no reference says it. */
  private readonly edges = new Map<string, (At & { by?: true })[]>();
  private readonly lost: { file: string; at: string; reference: string; /** It leads out of the chosen files, or nobody can say where. */ out: boolean }[] = [];
  /** Other files that are whole APIs of their own. Their operations can use the same schemas. */
  readonly documents: string[] = [];
  /** The file whose rules hold for the operation that is looked at. */
  private around: At;

  constructor(private readonly sources: Sources) {
    const main: At = { file: sources.main, pointer: '' };
    this.version = versionOf(this.value(main));
    this.around = main;
    this.find(main);
    this.operations(main);
    for (const [file, { parsed: { value } }] of this.sources.placed) if (file !== main.file && isObject(value) && ('openapi' in value || 'swagger' in value)) {
      this.documents.push(file);
      const root: At = { file, pointer: '' };
      if (!this.sameVersion(file)) continue;
      this.around = root;
      this.find(root);
      this.operations(root);
    }
    this.around = main;
    this.connect();
  }
  private sameVersion(file: string) { try { return versionOf(this.value({ file, pointer: '' })).label === this.version.label; } catch { return false; } }
  /** Another API among the files that has another version. By which rules its parts are read depends on who reads them. */
  get mixed(): string | undefined { return this.documents.find(f => !this.sameVersion(f)); }
  /** References that leave the chosen files, or that could mean several things, and that could lead back to this place. By the
   *  rules of OpenAPI, a schema refers to nothing but schemas. So a schema that is missing cannot use a parameter, but it
   *  can use every schema, also one inside of an operation: such a schema has an address too. */
  blind(p: At): string[] { return [...new Set(this.lost.filter(l => l.out && this.canReach(l, p)).map(l => this.lostText(l)))]; }
  private canReach(l: { file: string; at: string }, p: At) {
    const from: At = { file: l.file, pointer: l.at }, way = steps(l.at), holder: At = { file: l.file, pointer: l.at.split('/').slice(0, -2).join('/') };
    // An example contains data, and refers to nothing.
    if (way.at(-2) === 'examples' && (l.at.startsWith('/components/examples/') ? this.isContainerOf(holder, 'components') : ['parameter', 'header', 'media'].some(k => this.isContainerOf(holder, k as Kind)))) return false;
    const kinds = this.kindsAt(from), to = this.kindsAt(p);
    // What nobody understands could be anything.
    return !kinds.length || !to.length || kinds.some(k => { const all = this.leadsTo(k); return !all || to.some(t => all.has(t)); });
  }
  private isContainerOf(p: At, kind: Kind) { return this.containers.has(`${kind} ${keyOf(p)}`); }
  private kindsAt(p: At): Kind[] {
    const o = this.occurrence(p), last = steps(p.pointer).at(-1), parent: At = { file: p.file, pointer: p.pointer.slice(0, p.pointer.lastIndexOf('/')) };
    const all = (Object.keys(NEW) as Kind[]).filter(k => this.isContainerOf(p, k));
    // The names of the headers belong to the response.
    if (last === 'headers') all.push(...(['response', 'encoding'] as const).filter(k => this.isContainerOf(parent, k)));
    return [...new Set([...all, ...o ? [o.itself ? o.role as 'parameter' | 'header' : 'schema' as const] : []])];
  }
  /** Everything that can be behind a part of this kind. Nothing if it can also name parts without a reference: links and callbacks do. */
  private leadsTo(kind: Kind): Set<Kind> | undefined {
    const out = new Set<Kind>([kind]);
    for (const k of out) { const every = EVERY[k]; if (every) out.add(every.kind); for (const [to] of Object.values(this.slots(k))) out.add(to); }
    return ['root', 'components', 'paths', 'item', 'operation', ...this.version.draft === 2 ? [] : ['response', 'callback']].some(k => out.has(k as Kind)) ? undefined : out;
  }
  private lostText(l: { file: string; at: string; reference: string; out: boolean }) { const line = this.line({ file: l.file, pointer: l.at }); return `"${l.reference}" in ${l.file}${line ? `, line ${line}` : ''} leads to ${l.out ? 'something that is not among the files, or that is not certain. It could use this too' : 'nothing that is known'}`; }
  private leaves(p: At, reference: string) { try { this.sources.target(p.file, p.pointer, reference); return false; } catch (e) { return e instanceof Blocked && !['missing-definition', 'bad-reference'].includes(e.code); } }
  private value(p: At): unknown { return valueAt(this.sources.placed.get(p.file)?.parsed.value, p.pointer); }
  private line(p: At) { return this.sources.placed.get(p.file)?.parsed.line(p.pointer); }
  private slots(kind: Kind) { return SLOTS[this.version.draft][kind] ?? {}; }
  private refers(p: At): string | undefined { const r = object(this.value(p)).$ref; return typeof r === 'string' ? r : undefined; }
  private to(p: At, reference: string): At | undefined { try { const t = this.sources.target(p.file, p.pointer, reference); return { file: t.place, pointer: t.pointer }; } catch { return undefined; } }

  /** Everything that a part contains, by the rules of this version. */
  private *inside(at: At, kind: Kind): Generator<{ at: At; kind: Kind; name: string; word: string }> {
    const v = object(this.value(at)), every = EVERY[kind], slots = this.slots(kind);
    if (every) { for (const n of Object.keys(v).filter(every.names)) yield { at: under(at, n), kind: every.kind, name: n, word: kind }; return; }
    for (const [word, [to, shape]] of Object.entries(slots)) {
      if (!own(v, word)) continue;
      if (!shape) yield { at: under(at, word), kind: to, name: word, word };
      else if (shape === 'list' ? Array.isArray(v[word]) : isObject(v[word])) for (const n of Object.keys(v[word] as object)) yield { at: under(at, word, n), kind: to, name: n, word };
    }
  }

  // ---- all places, also those that nothing uses ----

  private find(main: At) {
    const open: { at: At; kind: Kind; role: Role; content?: At; media?: string }[] = [{ at: main, kind: 'root', role: 'named' }];
    for (let x = open.pop(); x; x = open.pop()) {
      const { at, kind, content, media } = x, v = this.value(at), role: Role = kind === 'body' ? 'request' : kind === 'response' || kind === 'parameter' || kind === 'header' ? kind : x.role;
      if (v === undefined) continue;
      if (kind === 'schema') { if (!this.occurrences.has(keyOf(at))) this.occurrences.set(keyOf(at), { ...at, role, ...content && { content, media } }); continue; }
      if (!isObject(v) || this.containers.has(`${kind} ${keyOf(at)}`)) continue;
      this.containers.add(`${kind} ${keyOf(at)}`);
      const ref = this.refers(at), to = ref === undefined ? undefined : this.to(at, ref);
      if (to) open.push({ ...x, at: to, role });
      if (ref !== undefined && kind !== 'item') continue;
      // In 2.0, only the one for the content has a schema. All others are one.
      const body = this.version.draft === 2 && kind === 'parameter' && v.in === 'body';
      if (this.version.draft === 2 && (kind === 'header' || (kind === 'parameter' && !body))) { this.occurrences.set(keyOf(at), { ...at, role, itself: true }); continue; }
      for (const c of this.inside(at, kind)) open.push({ at: c.at, kind: c.kind, role: body ? 'request' : role, ...kind === 'content' ? { content: at, media: c.name } : kind === 'media' && c.kind === 'schema' ? { content, media } : {} });
    }
  }

  // ---- what each operation uses ----

  /** What is there, behind references. */
  private real(at: At, c: Context): { at: At; c: Context } | undefined {
    const seen = new Set<string>();
    let over = c.over;
    for (let p: At | undefined = at; p && !seen.has(keyOf(p)); ) {
      seen.add(keyOf(p));
      const ref = this.refers(p);
      if (ref === undefined) return { at: p, c: over === c.over ? c : { ...c, over } };
      p = this.to(p, ref);
      if (p) over = steps(p.pointer).at(-1) ?? p.file;
    }
    return undefined;
  }
  private use(at: At, c: Context) {
    if (this.value(at) === undefined) return;
    const all = this.uses.get(keyOf(at)) ?? [], use: ApiUse = { ...c, at };
    if (!all.some(u => useText(u) === useText(use))) this.uses.set(keyOf(at), [...all, use]);
    return use;
  }
  /** The place, and everything that it leads to over references. The last one is what is really there. */
  chain(at: At): At[] {
    const all: At[] = [];
    for (let p: At | undefined = at; p && !all.some(a => keyOf(a) === keyOf(p!)); ) { all.push(p); const ref = this.refers(p); p = ref === undefined ? undefined : this.to(p, ref); }
    return all;
  }
  private usePart(entry: At, at: At, c: Context, uses: (ApiUse | undefined)[]) {
    const found = uses.filter(u => u !== undefined), all = found.length ? found : [{ ...c, at }];
    for (const p of this.chain(entry)) { const there = this.partUses.get(keyOf(p)) ?? []; this.partUses.set(keyOf(p), [...there, ...all.filter(u => !there.some(t => keyOf(t.at) === keyOf(u.at) && useText(t) === useText(u)))]); }
  }
  /** A parameter or a header itself, or a reference to one. */
  isPart(p: At) { return this.partUses.has(keyOf(p)) || this.containers.has(`parameter ${keyOf(p)}`) || this.containers.has(`header ${keyOf(p)}`); }
  usesOfPart(p: At): ApiUse[] { return (this.partUses.get(keyOf(p)) ?? []).map(u => ({ ...u, line: this.line(u.at) })); }
  private operations(main: At) {
    const root = object(this.value(main)), inside = main.file === this.sources.main ? {} : { inside: `the API in ${main.file}` }, taken = main.file === this.sources.main;
    for (const { at, name } of this.inside(under(main, 'paths'), 'paths')) this.item(at, { ...START, address: name, taken, ...inside }, [], taken ? `/paths${step(name)}` : undefined);
    if (this.version.draft === 2020) for (const name of Object.keys(object(root.webhooks))) this.item(under(main, 'webhooks', name), { ...START, address: name, inside: taken ? 'webhook' : `${inside.inside}, webhook` }, []);
  }
  /** "way" are the operations around it. A callback can lead back to its own operation. */
  private item(at: At, c: Context, way: string[], key?: string) {
    const real = this.real(at, c);
    if (!real) return;
    for (const m of METHODS) {
      const o = under(real.at, m);
      if (!own(this.slots('item'), m) || !isObject(this.value(o)) || way.includes(keyOf(o))) continue;
      this.operation(real.at, o, { ...c, method: m.toUpperCase(), ...key !== undefined && { key: key + step(m) } }, [...way, keyOf(o)]);
    }
  }
  private note(c: Context, text = '', more: Omit<ApiPlaces['lines'][number], 'text'> = {}) { this.lines.push({ text: `${c.inside ? `${c.inside}: ` : ''}${c.method} ${c.address}${text}`, ...more }); }
  /** The same with other names, and with other parameters required. By the place of a parameter, or of a header in its list. */
  outlineWith(changed: Map<string, { name?: string; required?: boolean }>): Set<string> {
    return new Set(this.lines.map(l => {
      if (l.key === undefined) return l.text;
      const c = changed.get(l.key);
      return `${l.text}${l.where} ${c?.name ?? l.name}${c?.required ?? l.required ? ', required' : ''}`;
    }));
  }
  private operation(item: At, at: At, c: Context, way: string[]) {
    this.note(c);
    const old = this.version.draft === 2, o = object(this.value(at)), root = object(this.value(this.around));
    const listed = (k: 'consumes' | 'produces') => [o[k] ?? root[k]].flat().filter((x): x is string => typeof x === 'string'), types = (k: 'consumes' | 'produces') => { const all = listed(k); return !all.length || usable(all).length > 0; }, said = (k: 'consumes' | 'produces') => listed(k).length ? { types: listed(k) } : {};
    // An operation can have its own form of a parameter that its path has. Then the other one says nothing here.
    const parameters = new Map<string, { at: At; c: Context; entry: At }>(), hidden: ApiParameter[] = [];
    for (const from of [item, at]) for (const p of this.inside(from, from === at ? 'operation' : 'item')) if (p.kind === 'parameter') {
      const real = this.real(p.at, c), v = object(real && this.value(real.at));
      if (!real) continue;
      const id = `${String(v.in)} ${String(v.name)}`, other = parameters.get(id);
      if (other && keyOf(other.at) !== keyOf(real.at)) hidden.push({ where: String(v.in), name: String(v.name), entry: other.entry, at: other.at });
      parameters.set(id, { ...real, entry: p.at });
    }
    this.calls.push({ at, method: c.method, address: c.address, ...c.inside !== undefined && { inside: c.inside }, ...typeof o.operationId === 'string' && { id: o.operationId }, hidden, parameters: [...parameters.values()].map(({ at: p, entry }) => { const v = object(this.value(p)); return { where: String(v.in), name: String(v.name), entry, at: p }; }) });
    for (const { at: p, c: over, entry } of parameters.values()) {
      const v = object(this.value(p)), where = String(v.in), name = String(v.name);
      this.note(c, ', ', { key: keyOf(p), where, name, required: v.required === true });
      if (old && where === 'body') { this.use(under(p, 'schema'), { ...over, part: 'request', taken: c.taken && types('consumes'), ...said('consumes') }); continue; }
      const part = where === 'path' || where === 'query' || where === 'cookie' ? where : where === 'formData' ? 'form' : 'header', next: Context = { ...over, part, name, taken: c.taken && part !== 'cookie' && part !== 'form' && !(!old && part === 'header' && IGNORED_HEADER.test(name)) };
      this.usePart(entry, p, next, old ? [this.use(p, next)] : this.described(p, next));
    }
    if (!old && own(o, 'requestBody')) { const real = this.real(under(at, 'requestBody'), c); if (real) { this.note(c, `, request${object(this.value(real.at)).required === true ? ', required' : ''}`); this.content(real.at, { ...real.c, part: 'request' }); } }
    for (const { at: r, name: status } of this.inside(under(at, 'responses'), 'responses')) {
      const real = this.real(r, { ...c, part: 'response', status });
      this.note(c, `, response ${status}`);
      if (!real) continue;
      if (old) { const s = under(real.at, 'schema'); this.use(s, { ...real.c, ...said('produces'), taken: c.taken && types('produces') && object(this.value(s)).type !== 'file' }); } else this.content(real.at, real.c);
      this.headers(real.at, real.c);
    }
    if (!old) for (const name of Object.keys(object(o.callbacks))) {
      const real = this.real(under(at, 'callbacks', name), c);
      if (real) for (const { at: i, name: address } of this.inside(real.at, 'callback')) this.item(i, { ...START, address, inside: `callback "${name}" of ${c.inside ? `${c.inside}: ` : ''}${c.method} ${c.address}` }, way);
    }
  }
  private headers(of: At, c: Context) {
    for (const name of Object.keys(object(object(this.value(of)).headers))) {
      const real = this.real(under(of, 'headers', name), { ...c, name, part: c.part === 'response' ? 'response header' : c.part, taken: c.taken && !/^content-type$/i.test(name) });
      this.note(c, `, ${c.part} ${c.status ?? ''}, `, { key: keyOf(under(of, 'headers', name)), where: 'header', name });
      if (real) this.usePart(under(of, 'headers', name), real.at, real.c, this.version.draft === 2 ? [this.use(real.at, real.c)] : this.described(real.at, real.c));
    }
  }
  /** A parameter or a header of OpenAPI 3: with a schema, or with a text that contains something. */
  private described(p: At, c: Context) {
    // The import takes the first one, whatever it is.
    return [this.use(under(p, 'schema'), c), ...Object.keys(object(object(this.value(p)).content)).map((media, i) => this.use(under(p, 'content', media, 'schema'), { ...c, media, taken: c.taken && i === 0 }))];
  }
  private content(of: At, c: Context) {
    const all = object(object(this.value(of)).content), [first] = usable(Object.keys(all));
    for (const media of Object.keys(all)) {
      const m = under(of, 'content', media), next = { ...c, media, taken: c.taken && media === first };
      this.note(c, `, ${c.part} ${c.status ?? ''} ${media}`);
      this.use(under(m, 'schema'), next);
      for (const f of Object.keys(object(object(this.value(m)).encoding))) this.headers(under(m, 'encoding', f), { ...next, taken: false });
    }
  }

  // ---- what leads to a place ----

  private connect() {
    const add = (to: At, from: At & { by?: true }) => this.edges.set(keyOf(to), [...this.edges.get(keyOf(to)) ?? [], from]), all: { to: At; from: At }[] = [];
    for (const [file, { parsed }] of this.sources.placed) {
      for (const { reference, at } of references(parsed.value, OPENAPI_MAPS)) { const to = this.to({ file, pointer: at }, reference); if (to) { add(to, { file, pointer: at }); all.push({ to, from: { file, pointer: at } }); } else this.lost.push({ file, at, reference, out: this.leaves({ file, pointer: at }, reference) }); }
      // Behind the field that decides, a message can be of any of these schemas. No reference says so.
      visit(parsed.value, (s, way) => {
        const d = s.discriminator, from: At = { file, pointer: way.map(step).join('') };
        if (this.version.draft === 2 ? typeof d !== 'string' : !isObject(d)) return;
        for (const name of Object.values(object(object(d).mapping))) if (typeof name === 'string') { const to = this.named(name, file) ?? this.to(from, name); if (to) add(to, { ...from, by: true }); else this.lost.push({ file, at: `${from.pointer}/discriminator`, reference: name, out: this.severalNamed(name, file) || this.leaves(from, name) }); }
        for (const to of this.derived(from)) add(to, { ...from, by: true });
      }, OPENAPI_MAPS);
    }
    // What a schema refers to is a schema too, also in another file, or in a part that this version does not know.
    for (let n = -1; n !== this.occurrences.size; ) { n = this.occurrences.size; for (const { to, from } of all) if (this.occurrence(from) && !this.occurrence(to)) this.occurrences.set(keyOf(to), { ...to, role: 'named' }); }
  }
  /** A discriminator can name a schema without its address. */
  named(name: string, from = this.sources.main): At | undefined { const all = this.allNamed(name, from); return all.length === 1 ? all[0] : undefined; }
  private severalNamed(name: string, from: string) { return this.allNamed(name, from).length > 1; }
  /** In another file, the name can be one of this file or one of the main one. The versions of the standard do not agree. */
  private allNamed(name: string, from: string): At[] { return this.version.draft === 2 ? [] : [...new Set([this.sources.main, from])].map(file => ({ file, pointer: this.version.schemas + step(name) })).filter(at => this.value(at) !== undefined); }
  /** The named schemas that are built on this one, over any number of others. */
  derived(base: At): At[] {
    const found = new Map<string, At>(), all = this.children ??= [...this.occurrences.values()].filter(o => o.role === 'named').map(o => ({ at: { file: o.file, pointer: o.pointer }, on: (Array.isArray(object(this.value(o)).allOf) ? object(this.value(o)).allOf as unknown[] : []).flatMap((_, i) => { const p = under(o, 'allOf', String(i)), r = this.refers(p), t = r === undefined ? undefined : this.to(p, r); return t ? [keyOf(t)] : []; }) }));
    for (let open = [keyOf(base)]; open.length; ) { const next = all.filter(c => !found.has(keyOf(c.at)) && c.on.some(b => open.includes(b))); next.forEach(c => found.set(keyOf(c.at), c.at)); open = next.map(c => keyOf(c.at)); }
    return [...found.values()];
  }
  private children?: { at: At; on: string[] }[];

  /** The schema that a place belongs to: the place that has it, and not what it refers to. */
  occurrence({ file, pointer }: At): Occurrence | undefined { for (let p = pointer; ; p = p.slice(0, p.lastIndexOf('/'))) { const o = this.occurrences.get(`${file}#${p}`); if (o || !p) return o; } }

  /** Everything that gets what this place says, over any number of references. A message of the base can be of each kind
   *  that is built on it. But another kind that is built on it does not get anything from this one. */
  reached(at: At): Reached {
    const seen = new Set<string>(), uses: ApiUse[] = [], occurrences = new Map<string, Occurrence>(), elsewhere = new Map<string, At>();
    for (let open: (At & { by?: true })[] = [at]; open.length; ) {
      const p = open.pop()!, key = `${p.by ? 'by ' : ''}${keyOf(p)}`;
      if (seen.has(key) || seen.has(keyOf(p))) continue;
      seen.add(key);
      const o = this.occurrence(p);
      if (o) { if (!occurrences.has(keyOf(o))) { occurrences.set(keyOf(o), o); uses.push(...this.uses.get(keyOf(o)) ?? []); } } else if (p !== at && !this.isContainer(p)) elsewhere.set(keyOf(p), p);
      for (let q = p.pointer; ; q = q.slice(0, q.lastIndexOf('/'))) { open.push(...(this.edges.get(`${p.file}#${q}`) ?? []).filter(e => !p.by || q !== p.pointer || e.by || !/\/allOf\/\d+$/.test(e.pointer))); if (!q) break; }
    }
    const lined = <T extends At>(x: T) => ({ ...x, line: this.line(x) });
    return { uses: uses.map(u => ({ ...u, line: this.line(u.at) })), occurrences: [...occurrences.values()], elsewhere: [...elsewhere.values()].map(lined), unsure: this.lost.filter(l => !l.out || this.canReach(l, at)).map(l => this.lostText(l)) };
  }
  /** A part of an operation or of what operations share, and no named schema. */
  belongs(p: At) { const o = this.occurrence(p); return o ? o.role !== 'named' : this.isContainer(p); }
  private isContainer(p: At) { return (Object.keys(NEW) as Kind[]).concat('responses', 'callback', 'content', 'paths').some(k => this.containers.has(`${k} ${keyOf(p)}`)); }

  /** What a schema says in a way that its version does not have. The import is patient and understands some of it, and the
   *  official description of 2.0 allows more than its text. So a change is compared with this: it must not add anything. */
  foreign(): { at: At; text: string }[] {
    const { draft, label } = this.version, found = new Map<string, { at: At; text: string }>();
    for (const o of this.occurrences.values()) visit(this.value(o), (s, way) => {
      // A schema in another file can say itself which draft it is.
      const at = under(o, ...way), says = (text: string) => found.set(`${keyOf(at)} ${text}`, { at, text });
      if (this.sources.areaOf(at.file, at.pointer).draft !== draft) return;
      const words = Object.keys(s).filter(k => !(o.itself && !way.length && ['name', 'in', 'required', 'description'].includes(k)));
      for (const k of ['exclusiveMinimum', 'exclusiveMaximum']) if (k in s && typeof s[k] !== (draft === 2020 ? 'number' : 'boolean')) says(`In ${label}, "${k}" is ${draft === 2020 ? 'a number' : 'true or false'}`);
      if (draft === 2020) { if ('nullable' in s) says(`${label} does not have "nullable"`); return; }
      if (typeof s.$ref === 'string') { for (const k of words) if (k !== '$ref' && !k.startsWith('x-')) says(`In ${label}, "${k}" has no effect beside a reference`); return; }
      if (Array.isArray(s.type)) says(`${label} does not have a list of types`); else if (s.type === 'null') says(`${label} does not have the type "null"`);
      for (const k of words) if (!means(k, draft)) says(`${label} does not have "${k}"`);
    });
    return [...found.values()];
  }

  // ---- how values are written in a call ----

  /** What a schema allows, as far as the rules for writing it are different. */
  private wire(p: At, way: string[] = []): Wire {
    const v = this.value(p), ref = this.refers(p), out: Wire = {};
    if (!isObject(v) || way.includes(keyOf(p)) || way.length > 30) return { any: true };
    const inner = (at: At) => this.wire(at, [...way, keyOf(p)]), list = (k: string) => Array.isArray(v[k]) ? (v[k] as unknown[]).map((_, i) => inner(under(p, k, String(i)))) : [];
    if (ref !== undefined) { const t = this.to(p, ref); return t ? inner(t) : { any: true }; }
    const types = [v.type].flat().filter((t): t is string => typeof t === 'string'), values = Array.isArray(v.enum) ? v.enum : 'const' in v ? [v.const] : undefined, kinds = types.length ? types : values ? values.map(x => x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x) : isObject(v.properties) || isObject(v.additionalProperties) ? ['object'] : 'items' in v ? ['array'] : [];
    if (kinds.includes('null') || (this.sources.areaOf(p.file, p.pointer).draft === 3 && v.nullable === true)) out.empty = true;
    if (kinds.some(k => ['string', 'number', 'integer', 'boolean', 'bigint'].includes(k))) out.simple = true;
    if (kinds.includes('array')) out.list = 'items' in v ? inner(under(p, 'items')) : { any: true };
    if (kinds.includes('object')) out.object = Object.keys(object(v.properties)).some(n => { const w = inner(under(p, 'properties', n)); return w.list || w.object; }) ? 'nested' : 'flat';
    const parts = list('allOf'), some = [...list('oneOf'), ...list('anyOf')];
    // All of them hold, so the first one that says something about the type is enough. An object can be described in several.
    const said = parts.filter(w => !w.any);
    if (!kinds.length) Object.assign(out, said[0]);
    if (said.some(w => w.object === 'nested') && out.object) out.object = 'nested';
    if (some.length && !kinds.length) for (const w of some) { if (w.any) out.any = true; if (w.empty) out.empty = true; if (w.simple) out.simple = true; if (w.list) out.list ??= w.list; if (w.object && out.object !== 'nested') out.object = w.object; }
    return Object.keys(out).some(k => k !== 'empty') || kinds.includes('null') ? out : { any: true };
  }
  /** Every parameter and header with a type that is written by the rules of OpenAPI, and not as a content. */
  wires(): Map<string, { at: Occurrence; wire: Wire }> { return new Map([...this.occurrences.values()].filter(o => (o.role === 'parameter' || o.role === 'header') && !o.content).map(o => [keyOf(o), { at: o, wire: this.wire(o) }])); }
  /** The names in the address of a call. The fields of an object can be parameters of their own there. */
  spread(call: ApiCall): { name: string; of: ApiParameter; field: boolean }[] {
    const fields = (p: At, seen: string[] = []): string[] => {
      if (seen.includes(keyOf(p))) return [];
      const v = object(this.value(p)), ref = this.refers(p), to = ref === undefined ? undefined : this.to(p, ref), next = [...seen, keyOf(p)];
      return [...Object.keys(object(v.properties)), ...to ? fields(to, next) : [], ...(['allOf', 'oneOf', 'anyOf'] as const).flatMap(k => Array.isArray(v[k]) ? (v[k] as unknown[]).flatMap((_, i) => fields(under(p, k, String(i)), next)) : [])];
    };
    return call.parameters.filter(p => p.where === 'query').flatMap(p => {
      const v = object(this.value(p.at)), s = under(p.at, 'schema');
      const all = this.version.draft !== 2 && isObject(v.schema) && (v.style ?? 'form') === 'form' && v.explode !== false && this.wire(s).object ? [...new Set(fields(s))] : undefined;
      return (all ?? [p.name]).map(name => ({ name, of: p, field: all !== undefined }));
    });
  }

  /** Whose schema it is: a named one, one that a shared part of the file has, or one of a single operation. A parameter can also be for a whole address. */
  owner(p: At): { kind: 'schema' | 'part' | 'operation' | 'address'; name?: string } {
    const way = steps(p.pointer);
    if (this.occurrence(p)?.role === 'named') return { kind: 'schema', name: this.nameOf(p) };
    // Another file has no list for all of its parts, so what is shared is known from who leads there.
    if (p.file !== this.sources.main && !['components', 'responses', 'parameters', 'paths'].includes(way[0])) return way.length ? { kind: 'part', name: way[0] } : { kind: 'part', name: p.file };
    return way[0] === 'components' ? { kind: 'part', name: way[2] } : way[0] === 'responses' || way[0] === 'parameters' ? { kind: 'part', name: way[1] } : way[0] === 'paths' && way[2] === 'parameters' ? { kind: 'address', name: way[1] } : { kind: 'operation' };
  }

  /** What a named schema is called: by its place in a list, or as its file. */
  /** What a place is called for a reader: as its schema, its shared part, or its operation. */
  called(p: At): string {
    const { kind, name } = this.owner(p), way = steps(p.pointer), i = way.findIndex(s => METHODS.includes(s));
    if (kind !== 'operation' && name !== undefined) return name;
    return way[0] === 'paths' || way[0] === 'webhooks' ? `${way[2] ? `${way[2].toUpperCase()} ` : ''}${way[1]}` : i >= 0 ? way.slice(0, i + 1).join(' ') : p.file;
  }
  private nameOf(p: At): string { const o = this.occurrence(p)!, way = steps(o.pointer); return way.at(-1) ?? o.file; }
  /** The last step of this way is the name of a schema, and it can get another one there. */
  defines({ file, pointer }: At): boolean {
    const way = steps(pointer), list = steps(this.version.schemas), listed = LISTS.includes(way.at(-2)!);
    if (way.length === list.length + 1 && list.every((s, i) => way[i] === s)) return true;
    if (file === this.sources.main) return this.version.draft === 2020 && listed;
    // In another file, the schemas can stand in a list of JSON Schema, or directly at its start.
    return listed || (way.length === 1 && this.occurrences.get(keyOf({ file, pointer }))?.role === 'named' && !this.occurrences.has(`${file}#`) && !this.documents.includes(file));
  }

  /** The other types of the content that this place belongs to. */
  beside(at: At): Beside[] {
    const o = this.occurrence(at);
    if (!o?.content) return [];
    const target = (p: At) => { const r = this.refers(p), t = r === undefined || Object.keys(this.value(p) as object).length > 1 ? undefined : this.to(p, r); return t && keyOf(t); }, mine = target(o);
    return Object.keys(object(this.value(o.content))).filter(m => m !== o.media).flatMap((media): Beside[] => {
      const p = under(o.content!, media, 'schema');
      return this.value(p) === undefined ? [] : [{ at: p, media, how: mine !== undefined && target(p) === mine ? 'reference' : plain(this.value(p)) === plain(this.value(o)) ? 'copy' : 'different' }];
    });
  }
}

/** Whether nobody has to say in a new way how a value is written. Less than before is always fine. */
export function writtenAlike(was: Wire, now: Wire): boolean {
  if (was.any) return true;
  return !now.any && (!now.empty || was.empty === true) && (!now.simple || was.simple === true) && (!now.list || (was.list !== undefined && writtenAlike(was.list, now.list))) && (!now.object || now.object === was.object || was.object === 'nested');
}
export const wireText = (w: Wire): string => w.any ? 'any kind of value' : [...w.simple ? ['a single value'] : [], ...w.list ? [w.list.list || w.list.object ? 'a list of lists or objects' : w.list.empty ? 'a list with null in it' : 'a list'] : [], ...w.object ? [w.object === 'nested' ? 'an object with lists or objects in it' : 'an object'] : [], ...w.empty ? ['null'] : []].join(' or ');
