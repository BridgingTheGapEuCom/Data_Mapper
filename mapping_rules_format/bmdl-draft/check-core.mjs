// The rules of the BMDL draft, without interpreting it: no payload is read or mapped. It uses no file system, so the
// command check.mjs and the GUI share it. Paths use "/" on every system.

import { isFeelName, readFeel } from './feel.mjs';

const normal = p => {
  const parts = [], rooted = p.startsWith('/');
  for (const s of p.split('/')) {
    if (s === '..' && parts.length && parts.at(-1) !== '..') parts.pop();
    else if (s && s !== '.' && !(s === '..' && rooted)) parts.push(s);
  }
  return (rooted ? '/' : '') + parts.join('/');
};
const path = {
  join: (...p) => normal(p.filter(Boolean).join('/')),
  dirname: p => normal(`${p}/..`),
  relative(from, to) {
    const [a, b] = [from, to].map(p => normal(p).split('/').filter(Boolean));
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return [...a.slice(n).map(() => '..'), ...b.slice(n)].join('/');
  },
};

// One folder to check. "source" gives access to the files: parse(file) returns the JSON, or undefined if it cannot be
// read; exists(file); list(folder) returns [{ name, folder: true or false }]. "feel" is the
// parser of lezer-feel, if there is one. Without it, the text of an expression is not checked.
export function open(dir, source) {
  dir = normal(dir);
  const files = new Map();
  // The path is relative to the file that contains it.
  const open = (p, base = dir) => {
    const f = path.join(base, p);
    if (!files.has(f)) files.set(f, source.parse(f));
    return files.get(f);
  };
  const invalid = f => { throw new Error(`${f} is not valid JSON`); };
  const exists = (p, base = dir) => source.exists(path.join(base, p));
  const all = (ending, base = dir) => source.list(base).filter(e => !e.folder && e.name.endsWith(ending)).map(e => e.name).sort().map(n => open(n, base) ?? invalid(path.join(base, n)));
  // Every file in this folder and its subfolders, for one that is no longer at its path.
  const tree = base => source.list(base).flatMap(e => e.name.startsWith('.') || e.name === 'node_modules' ? []
    : e.folder ? tree(path.join(base, e.name)) : [path.join(base, e.name)]);
  let everything;
  const search = ending => (everything ??= tree(dir).sort()).filter(f => f.endsWith(ending));
  const integration = exists('integration.json') ? open('integration.json') ?? invalid('integration.json') : undefined;
  const bmdls = all('.bmdl.json');
  return { dir, feel: source.feel, udm: all('.udm.json'), bmdls, bmdl: bmdls[0], integration, open, exists, search, all, files };
}

// The states of the progress counts, in the order in which they are shown.
export const states = { mapped: 'mapped', unchanged: 'passed on unchanged', some: 'in some cases', described: 'not verifiable', undecided: 'with an open origin', missing: 'required and not mapped', skipped: 'left out on purpose' };

/**
 * The messages that a part of a call can come from: [call, message kinds]. The caller fills the request from what it
 * received and from its other calls. The called system fills the response from its request and from the calls it makes
 * itself. The list says nothing about the order of calls.
 */
export const originsOf = (message, call, parent, siblings) => {
  const all = ['request', 'response', 'error', 'status'];
  return message === 'request' ? [...parent ? [[parent, ['request']]] : [], ...siblings.filter(e => e !== call).map(e => [e, all])]
    : [[call, ['request']], ...(call.calls ?? []).map(e => [e, all])];
};

/** The checks that an operation can accept with a reason. */
export const codes = ['typeMismatch', 'notAList', 'optionalToRequired', 'comparison', 'noMatch', 'literalValue', 'limits', 'access'];
/** When "default" uses its fallback. */
export const fallbackCases = ['missing', 'null', 'emptyString', 'emptyList'];
/** What "generate" can make, with its type. */
export const generated = { uuid: 'string', currentDateTime: 'dateTime', currentDate: 'date', randomNumber: 'integer' };
/**
 * The functions. "inputs": the type is what a value has to fit, "many" takes a list of values, and "optional" can be
 * left out. "needs": what else has to be there. "options": notes for the developer, which are not checked.
 */
export const functions = {
  concat: { inputs: { values: { type: 'string', many: true } } },
  default: { inputs: { value: {}, fallback: {} }, options: ['when'] },
  lookup: { inputs: { value: { type: 'string' } }, options: ['table', 'onNoMatch'] },
  formatDate: { inputs: { value: {} }, options: ['pattern', 'onInvalid'] },
  toInteger: { inputs: { value: { type: 'string' } }, options: ['onInvalid'] },
  toString: { inputs: { value: {} } },
  multiply: { inputs: { values: { type: 'decimal', many: true } } },
  itemAt: { inputs: { items: {}, index: { optional: true } }, options: ['onOutOfRange'] },
  generate: { inputs: {}, needs: ['what'] },
  split: { inputs: { value: { type: 'string' }, separator: { optional: true } } },
  find: { inputs: { items: {} }, needs: ['as', 'where'], options: ['onNoMatch', 'onMultiple'] },
  filter: { inputs: { items: {} }, needs: ['as', 'where'] },
  flatten: { inputs: {}, needs: ['each'] },
  group: { inputs: { items: {} }, needs: ['as', 'by'] },
};

// The parts of an object. Its dynamic entries ("entries") are the fields whose names nobody knows before. They are one more
// part: a list of pairs with a name and a value, so everything that works with a list works with them. In a message, the
// object is still an object.
export function partsOf(object) {
  const free = object?.entries;
  if (!free?.key?.type || !free.value?.type) return object?.elements ?? [];
  const { key, value } = free, part = (x, name, role, nullable) => ({ ...x, name, role, required: true, nullable });
  return [...object.elements ?? [], { id: free.id, name: '(dynamic entries)', role: 'entries', required: false, nullable: false,
    type: { array: { items: { object: { elements: [part(key, '(name)', 'entryKey', false), part(value, '(value)', 'entryValue', value.nullable === true)], pair: free.id } } } } }];
}

// A value of several kinds ("union") is like an object, too: its parts are the kinds, so "params, if it is a list" is a path.
// In a message, there is only the value. Exactly one part is there, or at least one for "anyOf".
const virtual = new WeakMap();
// The rules between the fields of an object, by what they say. "oneOf": exactly one of the options is there. "anyOf": all fields of at least
// one option are there. "when": the value of one field says which others are there, which are required, and of which kind they are.
export const rulesOf = (object, kind) => (Array.isArray(object?.composition) ? object.composition : []).filter(c => c?.kind === kind);
/** What a rule says about one field: for which values it is there, and for which it is required. */
export function casesOf(rule, id) {
  const cases = rule.cases ?? [], there = cases.filter(c => c.elements?.includes(id)), values = l => l.flatMap(c => c.values);
  return { depends: there.length > 0, only: rule.only?.includes(id) === true, there: values(there), required: values(cases.filter(c => c.required?.includes(id))), options: cases.filter(c => c.options?.[id] !== undefined).map(c => ({ values: c.values, option: c.options[id] })) };
}

export function objectOf(type) {
  const union = type?.union;
  if (!union) return type?.object;
  if (!Array.isArray(union.options)) return undefined;
  if (!virtual.has(union)) {
    const options = union.options.filter(o => o?.id);
    virtual.set(union, {
      elements: options.map(o => ({ id: o.id, name: `(as ${o.name})`, role: 'option', required: false, nullable: false, type: o.type })),
      composition: [{ kind: union.kind === 'anyOf' ? 'anyOf' : 'oneOf', required: true, options: options.map(o => [o.id]), types: options.map(o => o.type) }],
      union: union.kind,
    });
  }
  return virtual.get(union);
}
// A number as it is written: "n" without the point, and how many digits are after it. Calculating with 0.1 would not be exact.
export function exact(v) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(v));
  if (!m) return undefined;
  let n = BigInt(`${m[1]}${m[2]}${m[3] ?? ''}`), scale = (m[3]?.length ?? 0) - Number(m[4] ?? 0);
  if (scale < 0) { n *= 10n ** BigInt(-scale); scale = 0; }
  while (scale > 0 && n % 10n === 0n) { n /= 10n; scale--; }
  return { n, scale };
}
// How many digits a number needs, in the way of XSD: 1.50 has one after the point, and 0.001 has three in all.
export function digitsOf(v) {
  const x = exact(v);
  return x && { fraction: x.scale, total: Math.max(String(x.n < 0n ? -x.n : x.n).length, x.scale) };
}
// Limits of numbers that only UDM 0.2 has, and the remark about the form of a text.
const NEW_LIMITS = ['exclusiveMinimum', 'exclusiveMaximum', 'fractionDigits', 'totalDigits', 'format'];
// Of two limits of the same kind, the one that counts if both have to hold.
export const stricter = (kind, a, b) => kind === 'enum' ? a.filter(x => b.includes(x)) : ['minLength', 'minimum', 'exclusiveMinimum'].includes(kind) ? Math.max(a, b) : ['maxLength', 'maximum', 'exclusiveMaximum', 'fractionDigits', 'totalDigits'].includes(kind) ? Math.min(a, b) : a;

// What version 0.1 of UDM does not have. Only a file that uses it says 0.2, so that other tools can still read all others.
export function newerThan01(definitions) {
  const found = new Set(), see = t => {
    if (t?.array) { if (t.array.nullableItems !== undefined) found.add('entries of a list that can be null ("nullableItems")'); if (t.array.uniqueItems !== undefined) found.add('lists without the same entry twice ("uniqueItems")'); see(t.array.items); }
    if (t?.union) { found.add('values of several kinds ("union")'); if (Array.isArray(t.union.options)) t.union.options.forEach(o => see(o?.type)); }
    if (Array.isArray(t?.object?.composition)) for (const c of t.object.composition) { if (c?.kind === 'when') found.add('fields that depend on a value ("when")'); if (c?.kind === 'anyOf') found.add('fields of which at least one has to be there ("anyOf")'); }
    if (t?.object) { if (t.object.entries) { found.add('dynamic entries ("entries")'); see(t.object.entries.key?.type); see(t.object.entries.value?.type); } t.object.elements?.forEach(e => { for (const k of ['examples', 'deprecated', 'access']) if (e?.[k] !== undefined) found.add(`"${k}" of a field`); see(e?.type); }); }
  };
  for (const d of definitions) {
    if (d?.description !== undefined) found.add('a description of a definition');
    if (Array.isArray(d?.constraints)) for (const c of d.constraints) if (NEW_LIMITS.includes(c?.kind)) found.add(`the limit "${c.kind}"`);
    see(d?.type);
  }
  return [...found];
}

const BUILTINS = ['string', 'integer', 'decimal', 'float', 'boolean', 'date', 'time', 'dateTime', 'binary', 'any'];
const LIMITS = ['enum', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum', ...NEW_LIMITS];
const FORMATS = { udm: ['0.1', '0.2'], bmdl: ['0.1', '0.2'], links: ['0.1', '0.2'] };
const COMPARISONS = ['equals', 'notEquals', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual'], TESTS = ['and', 'or', 'exists', 'notExists', ...COMPARISONS];
const isObject = x => typeof x === 'object' && x !== null && !Array.isArray(x), listOf = x => Array.isArray(x) ? x : [];
/** The words that a note to the developer can have. A fixed value is only possible where one value is missing. */
const NOTES = { onNoMatch: ['error', 'missing'], onOutOfRange: ['error', 'missing'], onInvalid: ['error', 'missing'], onMultiple: ['error', 'first'] };
const fixedNote = (note, name) => note !== 'onMultiple' && name !== 'find';

/**
 * What a schema or a mapping file has that is not known here: members, versions of the format, and words from a fixed list. It can be
 * a mistake, or something of a newer version. Somebody who relies on the file or changes it has to know, so it is an error, and an
 * editor does not change such a file. Each one is { id, text }, and in a mapping also { mapping, operation }.
 */
export function unknownIn(doc) {
  const found = [], tell = (id, text, at) => { if (!found.some(f => f.id === id && f.text === text)) found.push({ id, text, ...at }); };
  const only = (x, keys, id, where = '', at) => { if (isObject(x)) for (const k of Object.keys(x)) if (x[k] !== undefined && !keys.includes(k)) tell(id, `${where}"${k}" is not known here`, at); };
  const version = (v, kind) => { if (v !== undefined && !FORMATS[kind].includes(v)) tell(doc.id, `is written in version ${v} of ${kind.toUpperCase()}, and only ${FORMATS[kind].join(' and ')} are known here`); };
  if (Array.isArray(doc?.definitions)) { version(doc.udmVersion, 'udm'); schema(); }
  if (Array.isArray(doc?.mappings)) { version(doc.bmdlVersion, 'bmdl'); file(); }
  return found;

  function schema() {
    only(doc, ['udmVersion', 'id', 'version', 'name', 'source', 'definitions'], doc.id);
    only(doc.source, ['format', 'main', 'others', 'links'], doc.id, 'source: ');
    for (const d of doc.definitions) {
      only(d, ['id', 'name', 'description', 'type', 'constraints'], d?.id);
      type(d?.type, d?.id);
      for (const c of listOf(d?.constraints)) { if (!LIMITS.includes(c?.kind)) tell(d.id, `the limit "${c?.kind}" is not known here`); else only(c, ['kind', 'value'], d.id, `${c.kind}: `); }
    }
  }
  function type(t, id) {
    if (!isObject(t)) return;
    only(t, [['array', 'ref', 'builtin', 'object', 'union'].find(k => t[k] !== undefined)], id, 'type: ');
    only(t.array, ['items', 'minItems', 'maxItems', 'nullableItems', 'uniqueItems'], id, 'list: '); only(t.ref, ['definition'], id, 'reference: '); only(t.object, ['elements', 'composition', 'entries'], id, 'object: ');
    if (t.builtin !== undefined && !BUILTINS.includes(t.builtin)) tell(id, `type "${t.builtin}" is not known here`);
    type(t.array?.items, id);
    for (const e of listOf(t.object?.elements)) {
      only(e, ['id', 'name', 'role', 'required', 'nullable', 'type', 'default', 'description', 'sensitive', 'examples', 'deprecated', 'access'], e?.id);
      if (e?.role && !['property', 'element', 'attribute', 'text'].includes(e.role)) tell(e.id, `role "${e.role}" is not known here`);
      type(e?.type, e?.id);
    }
    const free = t.object?.entries;
    if (isObject(free)) {
      only(free, ['id', 'key', 'value'], free.id ?? id, 'dynamic entries: ');
      only(free.key, ['id', 'type', 'description', 'sensitive'], free.key?.id); only(free.value, ['id', 'type', 'nullable', 'description', 'sensitive'], free.value?.id);
      type(free.key?.type, free.key?.id); type(free.value?.type, free.value?.id);
    }
    for (const c of listOf(t.object?.composition)) {
      if (c?.kind === 'when') {
        only(c, ['kind', 'by', 'only', 'cases'], id, 'when: ');
        for (const x of listOf(c.cases)) only(x, ['values', 'elements', 'required', 'options'], id, 'when: ');
      } else if (c?.kind === 'oneOf' || c?.kind === 'anyOf') only(c, ['kind', 'required', 'options'], id, `${c.kind}: `);
      else tell(id, `composition "${c?.kind}" is not known here`);
    }
    if (isObject(t.union)) {
      only(t.union, ['kind', 'options'], id, 'several kinds: ');
      // "Exactly one" and "at least one" are not the same, so an unknown word is not taken as one of them.
      if (!['types', 'oneOf', 'anyOf'].includes(t.union.kind)) tell(id, `several kinds: "${t.union.kind}" is not known here`);
      for (const o of listOf(t.union.options)) { only(o, ['id', 'name', 'type'], o?.id); type(o?.type, o?.id); }
    }
  }

  function file() {
    only(doc, ['bmdlVersion', 'id', 'version', 'name', 'mappings'], doc.id);
    for (const m of doc.mappings) {
      const id = m?.id, at = { mapping: id }, see = (x, keys, where) => only(x, keys, id, where, at);
      see(m, ['id', 'name', 'description', 'schemas', 'inputs', 'output', 'let', 'operations', 'notMapped']);
      for (const x of listOf(m?.schemas)) see(x, ['document', 'version', 'path'], 'schemas: ');
      for (const x of listOf(m?.inputs)) { see(x, ['name', 'type', 'required'], `input "${x?.name}": `); see(x?.type, ['document', 'definition'], `input "${x?.name}": `); }
      see(m?.output, ['document', 'definition'], 'output: ');
      body(m, id, at);
    }
  }
  /** What a mapping and a loop have in common. */
  function body(x, id, at) {
    named(x?.let, id, at);
    for (const n of listOf(x?.notMapped)) only(n, ['target', 'reason'], id, 'notMapped: ', at);
    for (const op of listOf(x?.operations)) operation(op, at.mapping);
  }
  function operation(op, mapping) {
    const id = op?.id, at = { mapping, operation: id };
    only(op, ['id', 'description', 'accepted', 'map', 'transform', 'forEach', 'use', 'if', ...op?.if === undefined ? [] : ['then', 'elseIf', 'else']], id, '', at);
    for (const a of listOf(op?.accepted)) { only(a, ['check', 'target', 'reason'], id, 'accepted: ', at); if (a?.check !== undefined && !codes.includes(a.check)) tell(id, `accepted: the check "${a.check}" is not known here`, at); }
    if (op?.map) {
      only(op.map, ['source', 'target', 'fields', 'exclude'], id, 'map: ', at); value(op.map.source, id, at);
      for (const f of listOf(op.map.fields)) only(f, ['source', 'target'], id, 'field pair: ', at);
    }
    if (op?.transform) calculation(op.transform, ['target', 'literal'], id, at);
    if (op?.forEach) { only(op.forEach, ['source', 'as', 'target', 'let', 'operations', 'notMapped'], id, 'forEach: ', at); value(op.forEach.source, id, at); body(op.forEach, id, at); }
    if (op?.use) { only(op.use, ['mapping', 'inputs', 'target'], id, 'use: ', at); values(op.use.inputs, id, at); }
    if (op?.if !== undefined) {
      condition(op.if, id, at);
      for (const b of listOf(op.elseIf)) { only(b, ['if', 'then'], id, 'elseIf: ', at); condition(b?.if, id, at); listOf(b?.then).forEach(o => operation(o, mapping)); }
      for (const o of [...listOf(op.then), ...listOf(op.else)]) operation(o, mapping);
    }
  }
  function named(list, id, at) { for (const l of listOf(list)) calculation(l, ['name', 'description', 'target'], id, at, `"${l?.name}": `); }
  function calculation(c, more, id, at, where = '') {
    if (!isObject(c)) return;
    const f = typeof c.function === 'string' && Object.hasOwn(functions, c.function) ? functions[c.function] : undefined, words = c.instruction !== undefined || c.expression !== undefined;
    only(c, [...more, 'function', 'instruction', 'expression', 'inputs', ...f?.needs ?? [], ...f?.options ?? [], ...c.function === 'flatten' ? ['let'] : []], id, where, at);
    if (f && !words) only(c.inputs, Object.keys(f.inputs), id, `${where}${c.function}: input `, at);
    values(c.inputs, id, at, words);
    if (c.expression !== undefined) {
      only(c.expression, ['language', 'text'], id, `${where}expression: `, at);
      if (c.expression?.language !== undefined && c.expression.language !== 'feel') tell(id, `${where}the language "${c.expression.language}" is not known here. An expression is written in "feel"`, at);
    }
    if (f) for (const [k, list] of Object.entries(NOTES)) if (c[k] !== undefined && f.options?.includes(k) && !list.includes(c[k]) && !(fixedNote(k, c.function) && isObject(c[k]) && Object.keys(c[k]).join() === 'literal'))
      tell(id, `${where}${k}: ${JSON.stringify(c[k])} is not known here. It can be ${list.map(w => `"${w}"`).join(' or ')}${fixedNote(k, c.function) ? ', or a fixed value' : ''}`, at);
    if (c.function === 'default') for (const w of [c.when ?? []].flat()) if (!fallbackCases.includes(w)) tell(id, `${where}when: "${w}" is not known here`, at);
    condition(c.where, id, at);
    for (const e of listOf(c.each)) { only(e, ['source', 'as', 'keepEmpty'], id, `${where}each: `, at); value(e?.source, id, at); }
    for (const b of listOf(c.by)) { only(b, ['name', 'value'], id, `${where}by: `, at); value(b?.value, id, at); }
    if (c.function === 'flatten') named(c.let, id, at);
  }
  function value(v, id, at, collects = false) {
    if (!isObject(v)) return;
    only(v, 'literal' in v ? ['literal'] : ['from', 'path', ...collects ? ['as', 'collect'] : []], id, 'value: ', at);
    if (collects) value(v.collect, id, at);
  }
  function values(all, id, at, collects) { if (isObject(all)) for (const v of Object.values(all).flat()) value(v, id, at, collects); }
  function condition(c, id, at) {
    if (!isObject(c)) return;
    if (c.instruction !== undefined) { only(c, ['instruction', 'inputs'], id, 'condition: ', at); return values(c.inputs, id, at, true); }
    for (const [test, args] of Object.entries(c)) {
      if (!TESTS.includes(test)) { tell(id, `condition: "${test}" is not known here`, at); continue; }
      for (const x of [args].flat()) if (test === 'and' || test === 'or') condition(x, id, at); else value(x, id, at);
    }
  }
}

/** What version 0.1 of BMDL does not have, in the mappings of a file. */
export function newerBmdl(mappings) {
  const found = new Set();
  (function see(x) {
    if (!x || typeof x !== 'object') return;
    if (x.expression !== undefined) found.add('expressions ("expression")');
    if (x.collect !== undefined) found.add('one value from each item of a list ("collect")');
    for (const [k, v] of Object.entries(x)) if (k !== 'literal' && k !== 'table') see(v);
  })(listOf(mappings).map(m => [m?.let, m?.operations]));
  if (listOf(mappings).some(m => listOf(m?.inputs).some(i => i?.required !== undefined))) found.add('inputs that say if they can be missing ("required")');
  return [...found];
}

export function check({ dir: root, feel, udm: local, bmdls, integration, open, exists, search, all: allIn, files }) {
  const findings = [];
  let current = null; // operation, mapping or call being checked: { id, accepted, used, at }
  let base = []; // the target of the enclosing "forEach" operations, so that a location is a path from the output
  // "at" says where a finding belongs: { id, mapping, operation, interface, call, part, target }, as far as it is known.
  const report = (severity, rule, text, id = current?.id, at = {}) => {
    const message = id ? `${id}: ${text}` : text;
    if (!findings.some(f => f.rule === rule && f.message === message)) findings.push({ severity, rule, message, at: { ...current?.at, id, ...at } });
  };
  // Compatibility warnings carry a code, so the operation they belong to can accept them with a reason.
  const warn = (code, message) => {
    // In a field copy, "current.field" is the target of the pair being checked, and an entry covers only the pair it names.
    const a = current?.accepted.find(x => x.check === code && (x.target === undefined || (current.field && show(x.target) === show(current.field))));
    if (!a) return report('warning', 'compatibility', `${message} [${code}]`);
    current.used.add(a);
    report('accepted', 'compatibility', `${message} [${code}]: ${a.reason}`);
  };
  const stop = (rule, message) => { throw Object.assign(new Error(message), { rule, id: current?.id, at: { ...current?.at } }); };
  // An error stops only the part being checked, so later problems are still found.
  const guard = (fn, fallback) => {
    try { return fn(); } catch (e) {
      if (!e.rule) throw e;
      report('error', e.rule, e.message, e.id, e.at);
      return fallback;
    }
  };
  const need = (o, keys, what) => keys.forEach(k => { if (o?.[k] === undefined) stop('syntax', `${what} has no "${k}"`); });

  // ---- files; every path is relative to the file that contains it ----
  const relative = p => typeof p === 'string' && p.trim() && !/^([a-z][a-z0-9+.-]*:|[\\/])/i.test(p) && !p.includes('\\');
  const matches = s => d => d?.id === s.document && d.version === s.version;
  // The file a reference means: { doc, file }. If nothing is at its path, the project folder is searched by ID and version.
  const place = (s, base, ending) => {
    const doc = open(s.path, base);
    if (doc || exists(s.path, base)) return { doc, file: path.join(base, s.path) };
    const found = search(ending).filter(f => matches(s)(open(path.relative(root, f), root)));
    return found.length === 1 ? { doc: open(path.relative(root, found[0]), root), file: found[0], moved: true } : { found };
  };
  const read = (s, base, ending) => {
    if (!relative(s.path)) stop('syntax', `the path of ${s.document} must be relative and use "/": ${s.path}`);
    const { doc, file, moved, found } = place(s, base, ending), from = f => path.relative(base, f);
    const wanted = `${s.document} version ${s.version}`;
    if (found?.length) stop('reference', `${s.path} does not exist, and ${wanted} is in several places: ${found.map(from).join(', ')}`);
    if (!doc) stop('reference', `${s.path} does not exist or is not valid JSON`);
    if (moved) report('warning', 'reference', `${s.path} does not exist, but ${wanted} is in ${from(file)}; update the path`);
    return { doc, file };
  };
  // The mapping files: those the integration lists, or without an integration those in this folder.
  const bmdl = { mappings: [] }, home = new Map(); // home: mapping -> { dir, doc }
  let missingFile = false;
  const include = (doc, dir) => doc.mappings.forEach(m => { bmdl.mappings.push(m); home.set(m, { dir, doc }); });
  if (!integration) bmdls.forEach(doc => { guard(() => need(doc, ['id', 'version'], 'mapping file')); include(doc, root); });
  const seen = new Set();
  for (const f of integration?.mappingFiles ?? []) if (!guard(() => {
    need(f, ['document', 'version'], 'an entry in mappingFiles');
    const wanted = `${f.document} version ${f.version}`;
    if (seen.has(f.document)) stop('syntax', `mappingFiles lists ${f.document} more than once`);
    seen.add(f.document);
    const { doc, file } = f.path === undefined ? { doc: bmdls.find(matches(f)) ?? stop('reference', `${wanted} is not in this folder and needs a "path"`) } : read(f, root, '.bmdl.json');
    if (!Array.isArray(doc.mappings)) stop('reference', `${f.path} is not a mapping file`);
    if (!matches(f)(doc)) stop('reference', `${f.path} contains ${doc.id} version ${doc.version}, not ${wanted}`);
    include(doc, file ? path.dirname(file) : root);
    return true;
  }, false)) missingFile = true;
  // The schemas: those in this folder, and those that a mapping or the integration lists.
  const beside = dir => dir === root ? local : allIn('.udm.json', dir);
  const listed = [...bmdl.mappings, ...integration ? [integration] : []].flatMap(x => (x.schemas ?? []).flatMap(s => {
    const dir = home.get(x)?.dir ?? root;
    return s.path === undefined ? beside(dir).filter(matches(s)) : relative(s.path) ? [place(s, dir, '.udm.json').doc] : [];
  }));
  const udm = [...local, ...new Set(listed.filter(d => d?.definitions && !local.includes(d)))];

  // Versions of one document share IDs; anything else must not.
  const ids = new Map(), docs = new Map(), mappings = new Map();
  const unique = (id, owner) => {
    const seen = ids.get(id) ?? ids.set(id, new Set()).get(id);
    const clash = seen.has(owner.key) || [...seen].some(k => docs.get(k)?.id !== owner.id);
    if (clash) report('error', 'syntax', `duplicate id ${id}`, undefined, { id });
    seen.add(owner.key);
  };
  const usable = new Set(); // the valid rules between fields
  const READING = 6; // the version of the way to read an original
  // A name that is used twice. XML can use one name for an attribute and for an element of the same object.
  const twice = (all, same) => all.filter((x, i) => x.name && all.slice(0, i).some(y => y.name === x.name && same(x, y)));
  const strangers = doc => { for (const { id, text, ...at } of unknownIn(doc)) report('error', 'syntax', text, id, at); };
  const above = (low, high) => typeof low === 'number' && typeof high === 'number' && low > high;
  for (const doc of udm) guard(() => {
    need(doc, ['id', 'version'], `UDM document ${doc.id}`);
    const key = `${doc.id}@${doc.version}`, defs = new Map();
    if (docs.has(key)) stop('syntax', `${doc.id} has two documents with version ${doc.version}`);
    docs.set(key, { id: doc.id, defs });
    strangers(doc);
    const newer = doc.udmVersion === undefined || doc.udmVersion === '0.1' ? newerThan01(doc.definitions) : [];
    if (newer.length) report('warning', 'syntax', `has ${newer.join(' and ')}, so "udmVersion" has to be 0.2`, doc.id);
    if (doc.source !== undefined) {
      const { format, main, others = [], links } = doc.source ?? {}, file = [...files].find(([, d]) => d === doc)?.[0];
      if (typeof format !== 'string' || !format.trim()) report('error', 'syntax', 'source: "format" must say which format it was', doc.id);
      if (!Array.isArray(others)) report('error', 'syntax', 'source: "others" must be a list', doc.id);
      for (const f of [main, ...Array.isArray(others) ? others : []]) {
        if (!relative(f)) report('error', 'syntax', `source: the path of an original must be relative and use "/": ${f}`, doc.id);
        else if (file !== undefined && !exists(f, path.dirname(file))) report('warning', 'reference', `the original ${f} does not exist`, doc.id);
      }
      // Nothing depends on the links but the export into the original, so what is wrong with them is never an error.
      if (links !== undefined) {
        const wrong = text => report('warning', 'reference', `the links to the original cannot be used: ${text}`, doc.id), base = file === undefined ? undefined : path.dirname(file);
        if (!relative(links)) wrong(`the path must be relative and use "/": ${links}`);
        else if (base !== undefined && !exists(links, base)) wrong(`${links} does not exist`);
        else if (base !== undefined) {
          const c = open(links, base);
          if (typeof c !== 'object' || c === null || typeof c.sourceVersion !== 'string') wrong(`${links} is not a file with links`);
          else if (!FORMATS.links.includes(c.sourceVersion)) wrong(`${links} has the version ${c.sourceVersion}, which is not known here`);
          else if (c.document !== doc.id || c.version !== doc.version) wrong(`${links} is for ${c.document} ${c.version}, not for ${doc.id} ${doc.version}`);
          else if (c.sourceVersion !== '0.1' && !(Number.isInteger(c.import?.reading) && c.import.reading > 0 && c.import.reading <= READING)) wrong(`${links} was made by another version of the import, which is not known here`);
          else if (!Array.isArray(c.files) || typeof c.imported !== 'object' || c.imported === null || Array.isArray(c.imported)) wrong(`${links} is not complete`);
          else if (JSON.stringify(c.files.map(f => f?.path)) !== JSON.stringify([main, ...Array.isArray(others) ? others : []])) wrong(`${links} is about other files than the originals of this schema`);
        }
      }
    }
    const rules = []; // checked when all definitions are known
    // The value of a field says which others are there. It is a list of cases, and nothing is calculated.
    const dependent = (d, c, field, bad) => {
      // "elements" says for which values a field is described. Only a field in "only" must not be there for the others.
      const only = c.only ?? [];
      if (!Array.isArray(only)) bad('"only" is not a list');
      if (typeof c.by !== 'string') bad('"by" is missing: the field whose value decides');
      const by = field(c.by), type = last(by.type), its = constraintsOf(by.type).filter(x => x.kind === 'enum' && Array.isArray(x.value)), seen = new Set(), depends = new Set(), others = rulesOf(d.type.object, 'when').filter(x => x !== c).flatMap(x => Array.isArray(x.cases) ? x.cases.flatMap(y => y?.elements ?? []) : []), chosen = rulesOf(d.type.object, 'oneOf').flatMap(x => Array.isArray(x.options) ? x.options.flat() : []);
      if (type?.builtin === undefined || type.builtin === 'any') bad(`${c.by} is not a simple value, so it cannot decide`);
      if (!Array.isArray(c.cases) || !c.cases.length || c.cases.some(x => !x || typeof x !== 'object')) bad('"cases" has to be a list of at least one');
      for (const x of c.cases) {
        if (!Array.isArray(x.values) || !x.values.length || x.values.some(v => !['string', 'number', 'boolean'].includes(typeof v))) bad('a case has no list of "values" that are a text, a number, true or false');
        for (const v of x.values) {
          if (seen.has(v)) bad(`the value ${JSON.stringify(v)} is in more than one case`);
          seen.add(v);
          const fits = type.builtin === 'boolean' ? typeof v === 'boolean' : ['integer', 'decimal', 'float'].includes(type.builtin) ? typeof v === 'number' && (type.builtin !== 'integer' || Number.isInteger(v)) : typeof v === 'string';
          if (!fits || its.some(l => !l.value.includes(v))) report('warning', 'syntax', `when: ${c.by} never has the value ${JSON.stringify(v)}`, d.id);
        }
        for (const k of ['elements', 'required']) if (x[k] !== undefined && !Array.isArray(x[k])) bad(`"${k}" is not a list`);
        for (const id of [...x.elements ?? [], ...x.required ?? []]) if (field(id) === by) bad(`${id} decides, so it cannot depend on itself`);
        for (const id of x.elements ?? []) {
          depends.add(id);
          if (only.includes(id) && field(id).required) bad(`${id} is only there for some values, so "required" of the field has to be false. The case says if it is required`);
          if (others.includes(id)) bad(`${id} depends on two fields`);
          if (chosen.includes(id)) bad(`${id} is also in a "oneOf"`);
        }
        if (x.options !== undefined && (typeof x.options !== 'object' || x.options === null || Array.isArray(x.options))) bad('"options" is not an object');
        for (const [id, o] of Object.entries(x.options ?? {})) if (!last(field(id).type)?.union?.options?.some?.(y => y?.id === o)) throw Object.assign(new Error(`when: ${o} is not a kind of ${id}`), { rule: 'reference', id: d.id });
      }
      for (const id of only) if (field(id) && !depends.has(id)) bad(`${id} is in "only", but in the "elements" of no case`);
      for (const x of c.cases) for (const id of [...x.required ?? [], ...Object.keys(x.options ?? {})]) if (only.includes(id) && !x.elements?.includes(id)) bad(`${id} is not there for ${x.values.map(v => JSON.stringify(v)).join(', ')}, so this case can say nothing about it`);
    };
    for (const d of doc.definitions) {
      unique(d.id, { key, id: doc.id }); defs.set(d.id, { ...d, doc: doc.id });
      if (d.description !== undefined && typeof d.description !== 'string') report('error', 'syntax', 'description is not text', d.id);
      if (d.type.object?.elements.filter(e => e.role === 'text').length > 1) report('error', 'syntax', 'has more than one element with the role "text"', d.id);
      d.type.object?.elements.forEach(e => {
        if (!e.role) report('error', 'syntax', 'has no "role"', e.id);
        unique(e.id, { key, id: doc.id });
        for (const k of ['required', 'nullable']) if (typeof e[k] !== 'boolean') report('error', 'syntax', `"${k}" must be true or false`, e.id);
        for (const k of ['sensitive', 'deprecated']) if (e[k] !== undefined && typeof e[k] !== 'boolean') report('error', 'syntax', `"${k}" must be true or false`, e.id);
        if (e.access !== undefined && !['readOnly', 'writeOnly'].includes(e.access)) report('error', 'syntax', '"access" must be "readOnly" or "writeOnly"', e.id);
        // They are only examples: whether they fit the type and its limits is not checked.
        if (e.examples !== undefined && !Array.isArray(e.examples)) report('error', 'syntax', '"examples" must be a list of values', e.id);
        else if (e.examples?.length && e.sensitive === true) report('info', 'syntax', 'is sensitive and has examples. Real data must not be among them', e.id);
        if (e.description !== undefined && typeof e.description !== 'string') report('error', 'syntax', 'description is not text', e.id);
      });
      const free = d.type.object?.entries;
      if (free !== undefined) guard(() => {
        const bad = text => { throw Object.assign(new Error(text), { rule: 'syntax', id: free?.id ?? d.id }); };
        if (typeof free !== 'object' || free === null || Array.isArray(free)) bad('dynamic entries: "entries" is not an object');
        for (const [what, x] of [['entries', free], ['key', free.key], ['value', free.value]]) {
          if (!x || typeof x !== 'object') bad(`dynamic entries: "${what}" is missing`);
          if (typeof x.id !== 'string' || !x.id) bad(`dynamic entries: "${what}" has no "id"`);
          unique(x.id, { key, id: doc.id });
        }
        if (typeof free.value.nullable !== 'boolean') report('error', 'syntax', '"nullable" must be true or false', free.value.id);
        for (const x of [free.key, free.value]) {
          if (x.sensitive !== undefined && typeof x.sensitive !== 'boolean') report('error', 'syntax', '"sensitive" must be true or false', x.id);
          if (x.description !== undefined && typeof x.description !== 'string') report('error', 'syntax', 'description is not text', x.id);
        }
      });
      const union = d.type.union;
      if (union !== undefined) guard(() => {
        const bad = text => { throw Object.assign(new Error(`several kinds: ${text}`), { rule: 'syntax', id: d.id }); };
        if (!Array.isArray(union?.options) || union.options.length < 2 || union.options.some(o => !o || typeof o !== 'object')) bad('"options" has to be a list of at least two');
        for (const o of union.options) {
          if (typeof o.id !== 'string' || !o.id) bad('an option has no "id"');
          unique(o.id, { key, id: doc.id });
          if (typeof o.name !== 'string' || !o.name.trim()) report('error', 'syntax', 'has no name', o.id);
        }
        for (const o of twice(union.options, () => true)) report('warning', 'syntax', `the name "${o.name}" is used by two options`, o.id);
      });
      const members = new Set(), later = [];
      for (const c of d.type.object?.composition ?? []) guard(() => {
        const all = d.type.object.elements, bad = text => { throw Object.assign(new Error(`${c.kind}: ${text}`), { rule: 'syntax', id: d.id }); };
        const field = id => all.find(e => e.id === id) ?? (() => { throw Object.assign(new Error(`${c.kind}: ${id} is not an element of this object`), { rule: 'reference', id: d.id }); })();
        if (c.kind === 'when') return later.push(() => guard(() => { dependent(d, c, field, bad); usable.add(c); }));
        if (c.kind !== 'oneOf' && c.kind !== 'anyOf') return; // reported already
        if (typeof c.required !== 'boolean') bad('"required" must be true or false');
        if (!Array.isArray(c.options) || c.options.length < 2 || c.options.some(o => !Array.isArray(o) || !o.length)) throw Object.assign(new Error(`${c.kind} needs at least two options, each with at least one element`), { rule: 'syntax', id: d.id });
        if (c.kind === 'anyOf') {
          // Each option says which fields are there together. Unlike "oneOf", nothing is said about the others.
          c.options.flat().forEach(field);
          if (!c.required) report('warning', 'syntax', 'anyOf: with "required": false, this rule says nothing', d.id);
          else if (c.options.some(o => o.every(id => field(id).required === true))) report('info', 'syntax', 'anyOf: one of the options is always there, so this rule says nothing', d.id);
          usable.add(c);
          return;
        }
        for (const id of c.options.flat()) {
          field(id);
          if (members.has(id)) bad(`${id} is in more than one option`);
          members.add(id);
        }
        usable.add(c);
      });
      rules.push(...later);
    }
    // What a type says, down to the next element or definition, which is reported by itself.
    const checkType = (t, id, own = false) => {
      if (t?.array) {
        if (above(t.array.minItems, t.array.maxItems)) report('error', 'syntax', `needs at least ${t.array.minItems} items but allows at most ${t.array.maxItems}`, id);
        for (const k of ['nullableItems', 'uniqueItems']) if (t.array[k] !== undefined && typeof t.array[k] !== 'boolean') report('error', 'syntax', `"${k}" must be true or false`, id);
        checkType(t.array.items, id);
      } else if (t?.ref) {
        if (!defs.has(t.ref.definition)) report('error', 'reference', `its type ${t.ref.definition} does not exist in this schema`, id);
      } else if (t?.builtin !== undefined) {
        return; // one that is not known is reported already
      } else if (t?.union) {
        if (!own) report('error', 'syntax', 'a type of several kinds has to be a definition of its own', id);
      } else if (!t?.object) report('error', 'syntax', 'has no type', id);
      else if (!own) report('info', 'syntax', 'has an object that is not a definition of its own, so its fields are not checked', id);
    };
    // Where a type leads to through its references: "family" is what cannot be told apart in a message.
    const last = t => { for (const seen = new Set(); t?.ref && defs.has(t.ref.definition) && !seen.has(t); ) { seen.add(t); t = defs.get(t.ref.definition).type; } return t; };
    const constraintsOf = t => { const all = []; for (const seen = new Set(); t?.ref && defs.has(t.ref.definition) && !seen.has(t); ) { seen.add(t); const d = defs.get(t.ref.definition); all.push(...Array.isArray(d.constraints) ? d.constraints : []); t = d.type; } return all; };
    const family = t => { const e = last(t); return !e || e.ref ? undefined : e.array ? 'list' : e.object ? 'object' : ['integer', 'decimal', 'float'].includes(e.builtin) ? 'number' : e.builtin; };
    rules.forEach(f => f());
    for (const d of doc.definitions) {
      const elements = d.type.object?.elements ?? [], limit = kind => (d.constraints ?? []).find(c => c.kind === kind)?.value;
      checkType(d.type, d.id, true);
      if (Array.isArray(d.type.union?.options)) {
        const all = d.type.union.options.filter(o => o?.id);
        for (const o of all) { checkType(o.type, o.id); if (last(o.type) === d.type) report('error', 'reference', 'leads back to the same choice, so it is no kind of its own', o.id); }
        if (d.type.union.kind === 'types') for (const [i, o] of all.entries()) {
          const f = family(o.type), same = f && f !== 'any' && all.slice(0, i).find(x => family(x.type) === f);
          if (same) report('warning', 'syntax', `cannot be told apart from ${same.id}, so it is not "types" but "oneOf" or "anyOf"`, o.id);
        }
      }
      for (const [low, high] of [['minLength', 'maxLength'], ['minimum', 'maximum']]) if (above(limit(low), limit(high))) report('error', 'syntax', `${low} ${limit(low)} is more than ${high} ${limit(high)}`, d.id);
      for (const [low, high] of [['exclusiveMinimum', 'maximum'], ['minimum', 'exclusiveMaximum'], ['exclusiveMinimum', 'exclusiveMaximum']]) if (typeof limit(low) === 'number' && limit(low) >= limit(high)) report('error', 'syntax', `${low} ${limit(low)} and ${high} ${limit(high)} allow nothing`, d.id);
      if (above(limit('fractionDigits'), limit('totalDigits'))) report('warning', 'syntax', `fractionDigits ${limit('fractionDigits')} is more than totalDigits ${limit('totalDigits')}`, d.id);
      for (const c of d.constraints ?? []) if (NEW_LIMITS.includes(c?.kind)) {
        const digits = c.kind.endsWith('Digits'), ok = c.kind === 'format' ? typeof c.value === 'string' && c.value.trim() : digits ? Number.isInteger(c.value) && c.value >= (c.kind === 'totalDigits' ? 1 : 0) : typeof c.value === 'number', t = last(d.type);
        if (!ok) report('error', 'syntax', `${c.kind} must be ${c.kind === 'format' ? 'a text' : digits ? `a whole number, ${c.kind === 'totalDigits' ? 1 : 0} or more` : 'a number'}`, d.id);
        else if (c.kind !== 'format' && t && !t.ref && !(digits ? ['integer', 'decimal'] : ['integer', 'decimal', 'float']).includes(t.builtin)) report('warning', 'syntax', `the limit "${c.kind}" has no effect on this type`, d.id);
      }
      for (const e of elements) {
        if (typeof e.name !== 'string' || !e.name.trim()) report('error', 'syntax', 'has no name', e.id);
        checkType(e.type, e.id);
      }
      const { key: k, value: v } = d.type.object?.entries ?? {};
      for (const x of [k, v]) if (x?.id) checkType(x.type, x.id);
      if (k?.id && k.type) {
        const t = last(k.type);
        if (!t?.ref && t?.builtin !== 'string') report('error', 'syntax', 'the name of a field is always a text, so its type has to be "string"', k.id);
      }
      for (const e of twice(elements.filter(e => e.role !== 'text'), (x, y) => (x.role === 'attribute') === (y.role === 'attribute'))) report('warning', 'syntax', `the name "${e.name}" is used twice in this object`, e.id);
    }
    for (const d of twice(doc.definitions, () => true)) report('warning', 'syntax', `the name "${d.name}" is used by two definitions`, d.id);
    // Defaults come last, because the type may refer to a later definition.
    for (const e of doc.definitions.flatMap(d => d.type.object?.elements ?? [])) if (e.default !== undefined) {
      let t = e.type, limits = [];
      const follow = () => { while (t?.ref && defs.has(t.ref.definition)) { const d = defs.get(t.ref.definition); limits.push(...d.constraints ?? []); t = d.type; } };
      follow();
      // Of several kinds, it is the one that this value has.
      for (let n = 0; Array.isArray(t?.union?.options) && e.default !== null && n < 9; n++) {
        const is = typeof e.default === 'number' ? ['number'] : typeof e.default === 'string' ? ['string', 'date', 'time', 'dateTime', 'binary'] : [typeof e.default];
        t = (t.union.options.find(o => is.includes(family(o?.type))) ?? t.union.options.find(o => last(o?.type)?.union))?.type;
        follow();
      }
      const v = e.default, is = typeof v === 'number' ? (Number.isInteger(v) ? ['integer', 'decimal', 'float'] : ['decimal', 'float']) : typeof v === 'string' ? ['string', 'date', 'time', 'dateTime', 'binary'] : typeof v === 'boolean' ? ['boolean'] : [];
      const values = limits.find(c => c.kind === 'enum')?.value;
      if (!t?.ref && !(v === null ? e.nullable : is.includes(t?.builtin))) report('error', 'syntax', `default ${JSON.stringify(v)} does not fit its type`, e.id);
      else if (values && v !== null && !values.includes(v)) report('error', 'syntax', `default ${JSON.stringify(v)} is not one of ${values.join(', ')}`, e.id);
      if (e.required) report('info', 'syntax', 'has a default that is never used, because the field is required', e.id);
    }
  });
  // An anonymous definition belongs to the one place that refers to it.
  for (const doc of udm) {
    const refs = [];
    (function visit(x) {
      if (!x || typeof x !== 'object') return;
      if (x.ref?.definition) refs.push(x.ref.definition);
      Object.values(x).forEach(visit);
    })(doc.definitions);
    for (const d of doc.definitions.filter(d => !d.name)) {
      const n = refs.filter(r => r === d.id).length;
      if (n > 1) report('error', 'reference', `anonymous but used ${n} times; give it a name to reuse it`, d.id);
      if (n === 0) report('info', 'reference', 'anonymous and not used', d.id);
    }
  }

  for (const doc of new Set([...home.values()].map(h => h.doc))) {
    strangers(doc);
    if (doc.bmdlVersion === undefined) report('error', 'syntax', 'has no "bmdlVersion"', doc.id);
    const newer = doc.bmdlVersion === '0.1' ? newerBmdl(doc.mappings) : [];
    if (newer.length) report('warning', 'syntax', `has ${newer.join(' and ')}, so "bmdlVersion" has to be 0.2`, doc.id);
  }
  bmdl.mappings.forEach((m, i) => {
    unique(m.id, { key: `mapping ${i}`, id: `mapping ${i}` });
    mappings.set(m.id, m);
    if (m.description !== undefined && typeof m.description !== 'string') report('error', 'syntax', 'description is not text', m.id, { mapping: m.id });
  });

  (function identify(ops) {
    for (const op of ops) {
      if (!op.id) report('error', 'syntax', `operation {${Object.keys(op)}} has no "id"`);
      else unique(op.id, { key: 'operation', id: 'operation' });
      if (op.description !== undefined && typeof op.description !== 'string') report('error', 'syntax', 'description is not text', op.id);
      [op.forEach?.operations, op.then, ...(op.elseIf ?? []).map(b => b.then), op.else].forEach(list => identify(list ?? []));
    }
  })(bmdl.mappings.flatMap(m => m.operations ?? []));

  // The schema versions the mapping being checked is designed for.
  let view = { versions: new Map(), defs: new Map(), unreadable: new Set() };
  // "each" runs the check of one entry. With "guard", a wrong entry is reported and the others still count.
  function schemas(m, dir = root, each = fn => fn()) {
    const versions = new Map(), defs = new Map(), unreadable = new Set();
    for (const s of m.schemas) {
      if (s?.document) unreadable.add(s.document);
      each(() => {
        need(s, ['document', 'version'], `schemas of ${m.id}`);
        if (versions.has(s.document)) stop('syntax', `${m.id} lists ${s.document} more than once`);
        const wanted = `${s.document} version ${s.version}`, is = matches(s);
        if (s.path !== undefined) {
          const file = read(s, dir, '.udm.json').doc;
          if (!is(file)) stop('reference', `${s.path} contains ${file.id} version ${file.version}, not ${wanted}`);
        }
        const doc = docs.get(`${s.document}@${s.version}`) ?? stop('reference', `${wanted} does not exist`);
        if (s.path === undefined && !beside(dir).some(is)) stop('reference', `${wanted} is in another folder and needs a "path"`);
        versions.set(s.document, s.version);
        doc.defs.forEach((d, id) => defs.set(id, d));
        unreadable.delete(s.document);
      });
    }
    return { versions, defs, unreadable };
  }

  // ---- types; null means the type cannot be known ----
  const def = id => view.defs.get(id) ?? stop('reference', `definition ${id} does not exist`);
  const resolve = t => { while (t?.ref) t = def(t.ref.definition).type; return t; };
  // The type is not known when the entry for its schema is wrong, which is reported once, for that entry.
  const named = r => !view.versions.has(r.document) && view.unreadable.has(r.document) ? null : !view.versions.has(r.document) ? stop('reference', `${r.document} is not listed in schemas`)
    : def(r.definition).doc === r.document ? { ref: { definition: r.definition } }
    : stop('reference', `${r.definition} is not in ${r.document}`);
  // An element of a oneOf can always be absent. Its own "required" counts only when its option is used: "needed".
  const derived = new Map();
  const inner = t => objectOf(resolve(t));
  const choices = t => { const o = inner(t); return (o?.composition ?? []).filter(c => o.union !== undefined || (c.kind === 'oneOf' && usable.has(c))); };
  const others = (t, kind) => { const o = inner(t); return o?.union === undefined ? rulesOf(o, kind).filter(c => usable.has(c)) : []; };
  const elements = t => {
    const o = inner(t);
    if (!o?.composition && !o?.entries) return o?.elements ?? [];
    if (!derived.has(o)) {
      const of = new Map(choices(t).flatMap(c => c.options.flat().map(id => [id, c])));
      const when = others(t, 'when'), ruled = e => { const rules = when.map(rule => ({ rule, ...casesOf(rule, e.id) })).filter(r => r.depends || r.required.length || r.options.length); return rules.length ? { ...e, rules } : e; };
      derived.set(o, partsOf(o).map(e => ruled(of.has(e.id) ? { ...e, required: false, needed: e.required || e.role === 'option', choice: of.get(e.id) } : e)));
    }
    return derived.get(o);
  };
  // Two options of "anyOf" can be there together, but only as fields of one object. A value is never a text and a list.
  const joint = (c, i, j) => c.kind === 'anyOf' && [i, j].every(n => [null, 'object'].includes(kind(c.types[n])));
  // Inside an unknown type nothing can be checked, so one mistake is not reported again by everything after it.
  const steps = (type, path = []) => path.map(id => {
    if (type === null) return { type, required: true, nullable: false };
    const e = elements(type).find(x => x.id === id) ?? stop('reference', `${id} cannot be reached here`);
    type = e.type;
    return e;
  });
  const at = (type, path) => path?.length ? steps(type, path).at(-1).type : type;
  // An entry that can be null is like a row of "flatten" that can be empty.
  const itemType = (t, what) => {
    const r = resolve(t);
    if (r && !r.array && r.builtin !== 'any') warn('notAList', `${what} is not a list`);
    return r?.array?.items ? r.array.nullableItems === true ? { ...r.array.items, absent: 'null' } : r.array.items : null;
  };
  const kind = t => { const r = resolve(t); return !r || r.builtin === 'any' ? null : r.builtin ?? (r.array ? 'list' : r.union ? 'one of several kinds' : 'object'); };
  const options = t => resolve(t)?.union?.options?.filter(o => o?.id);
  const nullItems = (from, to) => resolve(from).array.nullableItems === true && resolve(to).array.nullableItems !== true;
  // The same question as "fits", for kinds inside of kinds: every kind of the source has to be one of the target.
  const agrees = (from, to, seen = []) => {
    const [a, b] = [kind(from), kind(to)], [x, y] = [resolve(from), resolve(to)];
    if (!a || !b || x === y || seen.some(([p, q]) => p === x && q === y)) return true;
    seen = [...seen, [x, y]];
    if (x.union) return options(from).every(o => agrees(o.type, to, seen));
    if (y.union) return options(to).some(o => agrees(from, o.type, seen));
    if (a === 'list' && b === 'list') return !nullItems(from, to) && agrees(x.array.items, y.array.items, seen);
    return a === b ? a !== 'object' : a === 'integer' && b === 'decimal';
  };
  const fits = (from, to, where) => {
    const [a, b] = [kind(from), kind(to)];
    if (!a || !b) return report('info', 'compatibility', `${where}: not checked, type unknown`);
    if (options(from) || options(to)) return agrees(from, to) ? undefined : warn('typeMismatch', `${where}: ${a} does not fit ${b}`);
    if (a === 'list' && b === 'list') {
      if (nullItems(from, to)) warn('optionalToRequired', `${where}: an entry of the list can be null in the source, but not in the target`);
      return fits(resolve(from).array.items, resolve(to).array.items, where);
    }
    // Two dynamic entries fit if their names and their values do, whatever object they are from.
    const [p, q] = [from, to].map(t => a === 'object' && b === 'object' && resolve(t).object.pair !== undefined ? resolve(t).object.elements : undefined);
    if (p && q) {
      p.forEach((e, i) => { if (q[i]) fits(e.type, q[i].type, `${where} ${e.name}`); });
      if (p[1]?.nullable && q[1] && !q[1].nullable) warn('optionalToRequired', `${where} ${p[1].name}: the source can be null, the target cannot`);
      return;
    }
    const differs = a === 'object' && (Boolean(p) !== Boolean(q) || from.ref?.definition !== to.ref?.definition);
    if (differs || (a !== b && !(a === 'integer' && b === 'decimal'))) warn('typeMismatch', `${where}: ${a} does not fit ${b}`);
  };
  /** The type and the limits. */
  const suits = (from, to, where) => { fits(from, to, where); within(from, to, where); };
  const STR = { builtin: 'string' };
  // "known" are limits that no definition has: a fixed value has only itself, and some functions say what they can give.
  const literalType = v => v === null || typeof v === 'object' ? null
    : { builtin: typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'decimal') : typeof v, known: [{ kind: 'enum', value: [v] }] };

  // Does a literal fit what the schema says about the field? Patterns are not checked: their rules differ per schema language.
  const dateOk = v => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
  const timeOk = v => /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)?$/.test(v);
  const temporal = { date: dateOk, time: timeOk, dateTime: v => v[10] === 'T' && dateOk(v.slice(0, 10)) && timeOk(v.slice(11)) };
  const limits = t => { const all = []; while (t?.ref) { const d = def(t.ref.definition); all.push(...d.constraints ?? []); t = d.type; } return t?.known ? [...all, ...t.known] : all; };
  const problem = (v, t) => {
    const k = kind(t), limit = kind => limits(t).find(c => c.kind === kind)?.value;
    if (typeof v === 'string' && temporal[k] && !temporal[k](v)) return `is not a valid ${k}`;
    if (typeof v === 'string' && k === 'dateTime' && !v.endsWith('Z')) return 'is not in UTC, which ends with "Z"';
    if (limit('enum') && !limit('enum').includes(v)) return `is not one of ${limit('enum').join(', ')}`;
    const length = [...String(v)].length;
    if (typeof v === 'string' && length < limit('minLength')) return `is shorter than ${limit('minLength')} characters`;
    if (typeof v === 'string' && length > limit('maxLength')) return `is longer than ${limit('maxLength')} characters`;
    if (typeof v === 'number' && v < limit('minimum')) return `is less than ${limit('minimum')}`;
    if (typeof v === 'number' && v > limit('maximum')) return `is more than ${limit('maximum')}`;
    if (typeof v === 'number' && v <= limit('exclusiveMinimum')) return `is not more than ${limit('exclusiveMinimum')}`;
    if (typeof v === 'number' && v >= limit('exclusiveMaximum')) return `is not less than ${limit('exclusiveMaximum')}`;
    const has = typeof v === 'number' && k !== 'float' ? digitsOf(v) : undefined;
    if (has?.fraction > limit('fractionDigits')) return `has more than ${count(limit('fractionDigits'), 'digit')} after the point`;
    if (has?.total > limit('totalDigits')) return `has more than ${count(limit('totalDigits'), 'digit')}`;
  };
  const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

  // ---- do the limits of the source fit those of the target? ----
  // Everything that is said about a simple value, over all of its definitions. What is missing is not known, not unlimited.
  function facts(t) {
    const f = { kind: kind(t), patterns: [], formats: [] };
    for (const { kind: k, value: v } of limits(t)) if (k === 'pattern') f.patterns.push(v); else if (k === 'format') f.formats.push(v); else if (k === 'enum' ? Array.isArray(v) : typeof v === 'number') f[k] = f[k] === undefined ? v : stricter(k, f[k], v);
    const values = f.enum ?? [], put = (k, v) => { f[k] = f[k] === undefined ? v : stricter(k, f[k], v); }, number = ['integer', 'decimal', 'float'].includes(f.kind);
    // A list of values also says how long and how large they can be.
    if (values.length && values.every(v => typeof v === 'string')) { const n = values.map(v => [...v].length); put('minLength', Math.min(...n)); put('maxLength', Math.max(...n)); }
    if (values.length && values.every(v => typeof v === 'number')) { put('minimum', Math.min(...values)); put('maximum', Math.max(...values)); if (f.kind === 'decimal') put('fractionDigits', Math.max(...values.map(v => digitsOf(v)?.fraction ?? 0))); }
    if (!number) return f;
    if (f.kind === 'integer') f.fractionDigits = 0;
    // For whole numbers, "more than 0" and "at least 1" are the same.
    const whole = (v, by) => f.kind === 'integer' && Number.isSafeInteger(v) ? { v: v + by } : { v, open: true };
    const low = [...f.minimum === undefined ? [] : [{ v: f.minimum }], ...f.exclusiveMinimum === undefined ? [] : [whole(f.exclusiveMinimum, 1)]], high = [...f.maximum === undefined ? [] : [{ v: f.maximum }], ...f.exclusiveMaximum === undefined ? [] : [whole(f.exclusiveMaximum, -1)]];
    if (f.totalDigits !== undefined && f.kind !== 'float') { low.push(whole(-(10 ** f.totalDigits), 1)); high.push(whole(10 ** f.totalDigits, -1)); }
    f.low = low.reduce((a, b) => !a || b.v > a.v || (b.v === a.v && b.open) ? b : a, undefined); f.high = high.reduce((a, b) => !a || b.v < a.v || (b.v === a.v && b.open) ? b : a, undefined);
    // Numbers between two limits, with so many digits after the point, have no more digits than this.
    if (f.totalDigits === undefined && f.low && f.high && f.fractionDigits !== undefined) { const most = Math.max(Math.abs(f.low.v), Math.abs(f.high.v)), x = exact(most); if (x) f.mostDigits = String(x.n / 10n ** BigInt(x.scale)).length + f.fractionDigits; }
    return f;
  }
  const shown = all => `${all.slice(0, 5).map(v => JSON.stringify(v)).join(', ')}${all.length > 5 ? ` and ${all.length - 5} more` : ''}`;
  /** "never": no value of the source fits. "may": the source allows something that the target does not. "unknown": the source does not say. */
  function against(from, to) {
    const out = { never: [], may: [], unknown: [] }, a = facts(from), b = facts(to), decide = (never, may, unknown, text, ask) => { if (never) out.never.push(text); else if (unknown) out.unknown.push(ask); else if (may) out.may.push(text); };
    if (a.kind === 'boolean' && b.enum) a.enum ??= [true, false];
    for (const p of b.patterns) if (!a.patterns.includes(p)) out.unknown.push(`if it fits the pattern ${p}`);
    for (const f of b.formats) if (!a.formats.includes(f)) out.unknown.push(`if it has the format "${f}"${a.formats.length ? `, because the source says "${a.formats[0]}"` : ''}. A format is only a remark`);
    if (a.enum) {
      const all = a.enum.filter(v => !problem(v, from)), bad = all.filter(v => problem(v, to));
      if (bad.length) decide(bad.length === all.length, true, false, `${all.length === 1 ? 'it is always' : 'it can be'} ${shown(bad)}, which ${bad.length > 1 ? 'the target does not allow' : problem(bad[0], to)}`);
      return out;
    }
    if (b.enum) decide(b.enum.length > 0 && b.enum.every(v => problem(v, from)), false, true, `none of the values that the target allows is possible in the source: ${shown(b.enum)}`, `which values it can have. The target allows only ${shown(b.enum)}`);
    if (b.kind === 'string' && !b.enum) {
      const n = v => count(v, 'character');
      if (b.maxLength !== undefined) decide(a.minLength > b.maxLength, a.maxLength > b.maxLength, a.maxLength === undefined, `it can have up to ${n(a.maxLength > b.maxLength ? a.maxLength : a.minLength)}, and the target allows at most ${b.maxLength}`, `how long it can be. The target allows at most ${n(b.maxLength)}`);
      if (b.minLength > 0) decide(a.maxLength < b.minLength, (a.minLength ?? 0) < b.minLength, a.minLength === undefined, `it can have only ${n(a.maxLength < b.minLength ? a.maxLength : a.minLength)}, and the target needs at least ${b.minLength}`, `if it has at least ${n(b.minLength)}`);
    }
    if (!b.low && !b.high && b.fractionDigits === undefined) return out;
    if (b.enum) return out;
    const [aLow, aHigh, bLow, bHigh] = [a.low, a.high, b.low, b.high], under = (x, y) => x && y && (x.v < y.v || (x.v === y.v && (x.open || y.open))), needs = (x, low) => x.open ? `has to be ${low ? 'more' : 'less'} than ${x.v}` : `allows at ${low ? 'least' : 'most'} ${x.v}`;
    if (bHigh) decide(under(bHigh, aLow), aHigh && (aHigh.v > bHigh.v || (aHigh.v === bHigh.v && bHigh.open && !aHigh.open)), !aHigh, `it can be ${aHigh ? `${aHigh.open ? 'almost' : 'up to'} ${aHigh.v}` : `${aLow?.v} or more`}, and the target ${needs(bHigh, false)}`, `how large it can be. The target ${needs(bHigh, false)}`);
    if (bLow) decide(under(aHigh, bLow), aLow && (aLow.v < bLow.v || (aLow.v === bLow.v && bLow.open && !aLow.open)), !aLow, `it can be ${aLow ? `${aLow.open ? 'almost' : 'as small as'} ${aLow.v}` : `${aHigh?.v} or less`}, and the target ${needs(bLow, true)}`, `how small it can be. The target ${needs(bLow, true)}`);
    if (b.kind !== 'integer' && b.kind !== 'float' && b.fractionDigits !== undefined) decide(false, a.fractionDigits > b.fractionDigits, a.fractionDigits === undefined, `it can have ${count(a.fractionDigits, 'digit')} after the point, and the target allows ${b.fractionDigits}`, `how many digits it has after the point. The target allows ${b.fractionDigits}`);
    const most = a.totalDigits ?? a.mostDigits;
    if (b.totalDigits !== undefined && b.kind === 'decimal') decide(false, most > b.totalDigits, most === undefined, `it can have ${count(most, 'digit')} in all, and the target allows ${b.totalDigits}`, `how many digits it has in all. The target allows ${b.totalDigits}`);
    return out;
  }
  /** How many entries a list has. */
  function counted(x, y) {
    const out = { never: [], may: [], unknown: [] }, put = (n, m, u, text, ask) => { if (n) out.never.push(text); else if (u) out.unknown.push(ask); else if (m) out.may.push(text); }, n = v => v === 1 ? '1 entry' : `${v} entries`;
    if (y.maxItems !== undefined) put(x.minItems > y.maxItems, x.maxItems > y.maxItems, x.maxItems === undefined, `the list can have ${n(x.minItems > y.maxItems ? x.minItems : x.maxItems)}, and the target allows at most ${y.maxItems}`, `how many entries the list has. The target allows at most ${y.maxItems}`);
    if (y.minItems > 0) put(x.maxItems < y.minItems, (x.minItems ?? 0) < y.minItems, x.minItems === undefined, `the list can have only ${n(x.maxItems < y.minItems ? x.maxItems : x.minItems)}, and the target needs at least ${y.minItems}`, `if the list has at least ${n(y.minItems)}`);
    if (y.uniqueItems === true && x.uniqueItems !== true && !(x.maxItems < 2)) out.unknown.push('if an entry can be in the list twice. The target does not allow this');
    return out;
  }
  function limitsOf(from, to, seen = []) {
    const none = { never: [], may: [], unknown: [] }, [a, b] = [kind(from), kind(to)], [x, y] = [resolve(from), resolve(to)];
    // The same definition has the same limits.
    if (!a || !b || (from.ref && from.ref.definition === to.ref?.definition) || seen.some(([p, q]) => p === x && q === y)) return none;
    seen = [...seen, [x, y]];
    // Inside of something that can be empty or of another kind, nothing is certain.
    const maybe = (r, sure, what) => ({ never: sure ? r.never.map(t => what + t) : [], may: [...sure ? [] : r.never, ...r.may].map(t => what + t), unknown: r.unknown.map(t => what + t) });
    const both = (r, s) => ({ never: [...r.never, ...s.never], may: [...r.may, ...s.may], unknown: [...r.unknown, ...s.unknown] });
    if (x.union || y.union) {
      const sources = options(from) ?? [{ type: from }], targets = options(to) ?? [{ type: to }], same = (p, q) => p === q || (p === 'integer' && q === 'decimal');
      return sources.reduce((r, o) => {
        const fit = targets.filter(t => kind(o.type) && same(kind(o.type), kind(t.type))), all = fit.map(t => limitsOf(o.type, t.type, seen)), name = o.name ? `as ${o.name}, ` : '';
        // It is enough if one of them takes everything.
        if (!all.length || all.some(r => !r.never.length && !r.may.length && !r.unknown.length)) return r;
        return both(r, all.length === 1 ? maybe(all[0], false, name) : { never: [], may: [], unknown: [`${name}which kind of the target it fits`] });
      }, none);
    }
    if (a === 'list' && b === 'list') return both(counted(x.array, y.array), maybe(limitsOf(x.array.items, y.array.items, seen), x.array.minItems > 0 && x.array.nullableItems !== true, 'in the list, '));
    if (x.object?.pair !== undefined && y.object?.pair !== undefined) return x.object.elements.reduce((r, e, i) => both(r, maybe(limitsOf(e.type, y.object.elements[i].type, seen), !e.nullable, `${e.name}: `)), none);
    return a === 'object' || !(a === b || (a === 'integer' && b === 'decimal')) ? none : against(from, to);
  }
  const tell = ({ never, may, unknown }, where) => {
    // Every value would be wrong, so this is an error. What only some values can do is a warning, which can be accepted.
    if (never.length) report('error', 'compatibility', `${where}: can never fit: ${never.join('; ')}`);
    if (may.length) warn('limits', `${where}: may not fit: ${may.join('; ')}`);
    if (unknown.length) report('info', 'compatibility', `${where}: the source does not say ${unknown.join('; it does not say ')}`);
  };
  const within = (from, to, where) => { if (from && to) tell(limitsOf(from, to), where); };
  const literalFits = (v, to, where, nullable = true) => {
    if (v === null) return nullable ? undefined : warn('literalValue', `${where}: null is not allowed`);
    const k = kind(to), type = literalType(v);
    if (type && options(to)) {
      const ok = t => { const k = kind(t); return !k || (options(t)?.some(o => ok(o.type)) ?? ((type.builtin === k || (typeof v === 'string' && temporal[k]) || (typeof v === 'number' && (k === 'float' || (k === 'decimal')))) && !problem(v, t))); };
      return options(to).some(o => ok(o.type)) ? undefined : warn('literalValue', `${where}: ${JSON.stringify(v)} fits none of its kinds`);
    }
    if (!type || !k || !((typeof v === 'string' && temporal[k]) || (typeof v === 'number' && k === 'float') || type.builtin === k || (type.builtin === 'integer' && k === 'decimal'))) return fits(type, to, where);
    const text = problem(v, to);
    if (text) warn('literalValue', `${where}: ${JSON.stringify(v)} ${text}`);
  };

  // ---- values, conditions, functions ----
  // "pick.order" is the value named "order" in the row or group named "pick".
  const scopeType = (o, scope) => {
    const missing = () => stop('reference', `"${o.from}" is not defined here`);
    const [first, ...rest] = o.from.split('.');
    return rest.reduce((t, n) => t === null ? null : t.row && Object.hasOwn(t.row, n) ? t.row[n] : missing(), Object.hasOwn(scope, first) ? scope[first] : missing());
  };
  // Values known to be present, because an enclosing "if" checked them with "exists".
  const PRESENT = Symbol('present');
  const key = o => [o.from, ...(o.path ?? [])].join('/');
  const known = (scope, k) => [...(scope[PRESENT] ?? [])].some(x => x === k || x.startsWith(`${k}/`));
  const checked = c => c.exists ? [key(c.exists)] : (c.and ?? []).flatMap(checked);
  const failed = c => c.notExists ? [key(c.notExists)] : (c.or ?? []).flatMap(failed); // present when the condition is false
  // Values known because of a condition: [{ key, values, not }]. "kind is one of these", or with "not", none of these.
  const VALUES = Symbol('values');
  const assume = (scope, keys, values = []) => ({ ...scope, [PRESENT]: new Set([...(scope[PRESENT] ?? []), ...keys]), [VALUES]: [...(scope[VALUES] ?? []), ...values] });
  /** What a condition says about values if it is true, or if it is false. "exact": it says nothing else. */
  const told = (c, holds) => {
    const equal = c?.equals ?? c?.notEquals, sides = Array.isArray(equal) ? equal : [], from = sides.find(o => o?.from), literal = sides.find(o => o && 'literal' in o);
    if (from && literal && literal.literal !== null) return { facts: [{ key: key(from), values: [literal.literal], not: (c.equals === undefined) === holds }], exact: true };
    const parts = holds ? c?.and : c?.or, either = holds ? c?.or : undefined;
    if (Array.isArray(parts)) { const all = parts.map(x => told(x, holds)); return { facts: all.flatMap(x => x.facts), exact: all.every(x => x.exact) }; }
    // "kind is A or kind is B" is one list of values.
    if (Array.isArray(either)) { const all = either.map(x => told(x, true)), one = all.flatMap(x => x.facts); if (all.every(x => x.exact && x.facts.length === 1) && one.every(f => !f.not && f.key === one[0].key)) return { facts: [{ key: one[0].key, values: one.flatMap(f => f.values), not: false }], exact: true }; }
    return { facts: [], exact: false };
  };
  /** The values that something can have after all of this. "some" is only there if they are known. */
  const range = (facts, k) => {
    const mine = facts.filter(f => f.key === k), not = mine.filter(f => f.not).flatMap(f => f.values), lists = mine.filter(f => !f.not).map(f => f.values);
    return { some: lists.length ? lists.reduce((a, b) => a.filter(v => b.includes(v))).filter(v => !not.includes(v)) : undefined, not };
  };
  // What some functions give is known for certain. Everything else says nothing, and then it is not known if it fits.
  const wordsOf = t => {
    const f = facts(t), size = v => String(exact(v)?.n ?? '').length;
    if (f.kind === 'string') return [f.minLength ?? 0, f.maxLength];
    if (f.kind !== 'integer') return [0, undefined];
    return [f.low?.v > 0 ? size(f.low.v) : f.high?.v < 0 ? size(f.high.v) : 1, f.low && f.high && !f.low.open && !f.high.open ? Math.max(size(f.low.v), size(f.high.v)) : undefined];
  };
  const joined = (types, sure) => {
    const all = types.map(t => t ? wordsOf(t) : [0, undefined]), low = all.reduce((n, [x], i) => n + (sure[i] ? x : 0), 0);
    return { ...STR, known: [{ kind: 'minLength', value: low }, ...all.every(([, x]) => x !== undefined) ? [{ kind: 'maxLength', value: all.reduce((n, [, x]) => n + x, 0) }] : []] };
  };
  const product = types => {
    const all = types.map(facts), builtin = all.every(f => f.kind === 'integer') ? 'integer' : 'decimal', known = [], times = (x, y) => ({ n: x.n * y.n, scale: x.scale + y.scale }), number = ({ n, scale }) => Number(`${n}e-${scale}`), sum = k => all.reduce((n, f) => n + (f[k] ?? NaN), 0);
    if (all.some(f => f.kind === 'float')) return { builtin };
    const ends = all.map(f => f.low && f.high ? [exact(f.low.v), exact(f.high.v)] : undefined);
    if (ends.every(e => e?.[0] && e[1])) { const each = ends.reduce((a, e) => a.flatMap(x => e.map(y => times(x, y))), [{ n: 1n, scale: 0 }]).map(number); if (each.every(Number.isFinite)) known.push({ kind: 'minimum', value: Math.min(...each) }, { kind: 'maximum', value: Math.max(...each) }); }
    if (builtin === 'decimal' && sum('fractionDigits') >= 0) known.push({ kind: 'fractionDigits', value: sum('fractionDigits') });
    return { builtin, known };
  };
  /** One of two values: only what is said about both. */
  const either = (x, y) => {
    if (!x || resolve(x)?.builtin === undefined || resolve(x).builtin === 'any') return x;
    const [a, b] = [x, y].map(t => t ? facts(t) : { patterns: [], formats: [] }), known = [], builtin = kind(x), loose = (k, by) => { if (a[k] !== undefined && b[k] !== undefined) known.push({ kind: k, value: by(a[k], b[k]) }); };
    loose('enum', (p, q) => [...new Set([...p, ...q])]); for (const k of ['minLength', 'minimum', 'exclusiveMinimum']) loose(k, Math.min); for (const k of ['maxLength', 'maximum', 'exclusiveMaximum', 'fractionDigits', 'totalDigits']) loose(k, Math.max);
    for (const [k, l] of [['pattern', 'patterns'], ['format', 'formats']]) for (const v of a[l]) if (b[l].includes(v)) known.push({ kind: k, value: v });
    return { builtin, known };
  };
  const plain = v => { if (typeof v === 'object' && v !== null) stop('syntax', 'a fixed value is a text, a number, true, false or null'); };
  const operand = (o, scope) => {
    if (o && 'literal' in o) return plain(o.literal), literalType(o.literal);
    need(o, ['from'], 'value');
    const type = scopeType(o, scope);
    if (o.path?.length) usesOf(steps(type, o.path), 'source', o.from);
    return at(type, o.path);
  };
  const define = (scope, name, type) => name.includes('.') ? stop('syntax', `the name "${name}" contains a dot`) : Object.hasOwn(scope, name) ? stop('syntax', `the name "${name}" is already used here`) : { ...scope, [name]: type };
  function condition(c, scope) {
    if (typeof c?.instruction === 'string') return void Object.values(c.inputs ?? {}).flat().forEach(o => collected(o, scope));
    const [[name, args] = [], ...more] = Object.entries(c ?? {});
    if (more.length) stop('syntax', `a condition has more than one test: ${Object.keys(c)}`);
    if (name === 'and' || name === 'or') {
      if (!(args?.length > 1)) stop('syntax', `"${name}" needs at least two conditions`);
      return args.forEach(x => condition(x, scope));
    }
    if (name === 'exists' || name === 'notExists') return void operand(args, scope);
    if (!COMPARISONS.includes(name) || args?.length !== 2) stop('syntax', `invalid condition ${JSON.stringify(c)}`);
    const [a, b] = args.map(o => operand(o, scope)), [x, y] = [kind(a), kind(b)], numeric = ['integer', 'decimal', 'float'];
    if (x && y && x !== y && !(numeric.includes(x) && numeric.includes(y)) && !(x === 'date' && y === 'string')
      && !args.some((o, i) => typeof o.literal === 'string' && temporal[[y, x][i]])) return warn('comparison', `comparison of ${x} with ${y}`);
    args.forEach((o, i) => {
      if (!('literal' in o) || o.literal === null || 'literal' in args[1 - i] || !kind([b, a][i])) return;
      // "More than" can use a value the field never has; "equals" cannot.
      const text = name === 'equals' || name === 'notEquals' || temporal[kind([b, a][i])] ? problem(o.literal, [b, a][i]) : undefined;
      if (text) warn('literalValue', `comparison with ${JSON.stringify(o.literal)}, which ${text}`);
    });
  }
  /** One value from each item of a list, for a text that reads it by name. */
  function collected(o, scope) {
    if (o?.as === undefined && o?.collect === undefined) return operand(o, scope);
    need(o, ['from', 'as', 'collect'], 'value');
    const { from, path } = o, item = itemType(operand({ from, path }, scope), `"${o.as}"`);
    return { array: { items: operand(o.collect, define(scope, o.as, item)) } };
  }
  /** A calculation in FEEL. Its text and what it reads are checked, and nothing is calculated. */
  function calculated(f, inputs, where) {
    const { language, text } = f.expression ?? {};
    if (typeof language !== 'string' || typeof text !== 'string' || !text.trim()) stop('syntax', `${where}: "expression" needs a "language" and a "text"`);
    if (language !== 'feel') return null;
    const kinds = {};
    for (const [name, types] of Object.entries(inputs)) {
      if (!isFeelName(name)) report('error', 'syntax', `${where}: FEEL cannot read the name "${name}". It has only letters, digits and "_", and is no word of FEEL`);
      if (types.length > 1) report('error', 'syntax', `${where}: "${name}" has to be one value`);
      for (const t of types) {
        const x = resolve(t), one = x?.array ? resolve(x.array.items) : x;
        kinds[name] = one?.builtin;
        if (one && (one.builtin === undefined || ['any', 'binary'].includes(one.builtin))) report('error', 'syntax', `${where}: "${name}" has to be a simple value or a list of them, and not ${one.builtin ? `"${one.builtin}"` : one.array ? 'a list of lists' : one.union ? 'a value of several kinds' : 'an object'}`);
      }
    }
    if (!feel) report('info', 'syntax', `${where}: the text of this expression is not checked, because there is no parser for it`);
    else for (const f of readFeel(feel, text, kinds)) report(f.severity, 'syntax', `${where}: ${f.text}`);
    return null;
  }
  function result(f, scope, where) {
    const words = 'instruction' in f || 'expression' in f, forms = ['literal', 'function', 'instruction', 'expression'].filter(k => k in f);
    if (forms.length > 1) stop('syntax', `${where}: only one of ${forms.map(k => `"${k}"`).join(' and ')} is possible`);
    const inputs = Object.fromEntries(Object.entries(f.inputs ?? {}).map(([k, o]) => [k, [o].flat().map(x => words ? collected(x, scope) : operand(x, scope))]));
    if ('expression' in f) return calculated(f, inputs, where);
    if (words) { if (typeof f.instruction !== 'string' || !f.instruction.trim()) stop('syntax', `${where}: "instruction" has no text`); return null; }
    need(f, ['function'], 'transform');
    const expect = (k, t) => inputs[k].forEach(x => fits(x, t, `${where} (${f.function})`));
    if (Object.hasOwn(functions, f.function)) {
      const { inputs: wanted, needs = [] } = functions[f.function];
      need(f, needs, f.function);
      need(inputs, Object.keys(wanted).filter(k => !wanted[k].optional), f.function);
      for (const [k, { type }] of Object.entries(wanted)) if (type) expect(k, { builtin: type });
    }
    switch (f.function) {
      case 'concat': { const all = [f.inputs.values].flat(); return joined(inputs.values, all.map(o => 'literal' in o || !((p = presence(o.from, o.path ?? [], scope)) => p.absent || p.optional)())); }
      case 'lookup': return STR;
      case 'toString': {
        const [x] = inputs.value, k = kind(x), values = k === 'integer' ? facts(x).enum : undefined;
        return k === 'string' ? { ...STR, known: limits(x) } : values ? { ...STR, known: [{ kind: 'enum', value: values.map(String) }] } : k === 'integer' ? joined([x], [true]) : STR;
      }
      case 'split': { const [, most] = kind(inputs.value[0]) === 'string' ? wordsOf(inputs.value[0]) : []; return { array: { items: most === undefined ? STR : { ...STR, known: [{ kind: 'maxLength', value: most }] } } }; }
      case 'itemAt': return itemType(inputs.items[0], 'itemAt input');
      case 'default': {
        const unknown = [f.when ?? []].flat().find(w => !fallbackCases.includes(w));
        if (unknown !== undefined) stop('syntax', `default has unknown case "${unknown}"`);
        if (!f.when?.length) report('info', 'syntax', `${where}: fallback cases not specified`);
        const fallback = [f.inputs.fallback].flat()[0];
        if ('literal' in fallback) literalFits(fallback.literal, inputs.value[0], `${where} (default)`); else { fits(inputs.fallback[0], inputs.value[0], `${where} (default)`); return either(inputs.value[0], inputs.fallback[0]); }
        return inputs.value[0];
      }
      case 'multiply': return inputs.values.some(x => !kind(x)) ? null : product(inputs.values);
      case 'formatDate':
        if (f.pattern !== undefined && !(typeof f.pattern === 'string' && /^(YYYY|MM|DD|HH|mm|ss|[^A-Za-z])+$/.test(f.pattern))) stop('syntax', `${where}: a pattern has only the parts YYYY, MM, DD, HH, mm and ss, and no other letters. Describe everything else in words`);
        if (!['dateTime', 'time'].includes(kind(inputs.value[0]))) expect('value', { builtin: 'date' }); return STR;
      case 'generate': {
        if (f.inputs) stop('syntax', 'generate has no "inputs"');
        const builtin = generated[f.what];
        if (!builtin) report('info', 'syntax', `${where}: custom generated value "${f.what}"`);
        return builtin ? { builtin, ...f.what === 'uuid' && { known: [{ kind: 'minLength', value: 36 }, { kind: 'maxLength', value: 36 }, { kind: 'format', value: 'uuid' }] } } : null;
      }
      case 'toInteger': return { builtin: 'integer' };
      case 'find': case 'filter': {
        const item = itemType(inputs.items[0], `${f.function} input`);
        condition(f.where, define(scope, f.as, item));
        if (f.function === 'find') return item;
        // There can be fewer entries than before.
        const list = resolve(inputs.items[0])?.array;
        return list?.minItems > 0 ? { array: { ...list, minItems: undefined } } : inputs.items[0];
      }
      case 'flatten': {
        const row = {};
        let inner = scope;
        for (const e of f.each) {
          need(e, ['source', 'as'], 'flatten "each"');
          const t = itemType(operand(e.source, inner), `flatten "${e.as}"`);
          row[e.as] = t && e.keepEmpty ? { ...t, absent: true } : t;
          inner = define(inner, e.as, row[e.as]);
        }
        const before = inner;
        inner = letValues(f.let, inner);
        for (const n of Object.keys(inner)) if (!Object.hasOwn(before, n)) row[n] = inner[n];
        return { array: { items: { row } } };
      }
      case 'group': {
        if (!f.by.length) stop('syntax', 'group has an empty "by"');
        const item = itemType(inputs.items[0], 'group input'), inner = define(scope, f.as, item), row = {};
        for (const b of f.by) {
          need(b, ['name', 'value'], 'group "by"');
          if (b.name === 'items' || Object.hasOwn(row, b.name)) stop('syntax', `group cannot use the name "${b.name}" ${b.name === 'items' ? 'for a key' : 'twice'}`);
          row[b.name] = operand(b.value, inner);
        }
        const { minItems, maxItems } = resolve(inputs.items[0])?.array ?? {};
        return { array: { items: { row: { ...row, items: { array: { items: item, ...minItems > 0 && { minItems: 1 }, ...maxItems !== undefined && { maxItems } } } } }, ...minItems > 0 && { minItems: 1 }, ...maxItems !== undefined && { maxItems } } };
      }
      default: report('info', 'syntax', `custom function "${f.function}"`); return null;
    }
  }

  function letValues(list, scope) {
    for (const l of list ?? []) guard(() => {
      need(l, ['name'], 'let');
      if (l.target !== undefined) stop('syntax', `let "${l.name}" cannot have a target`);
      const type = guard(() => result(l, scope, l.name), null);
      scope = define(scope, l.name, type && unanswered(l) ? { ...type, unanswered: true } : type);
    });
    return scope;
  }

  const unusedDefault = e => e?.default === undefined ? '' : `; the schema declares the default ${JSON.stringify(e.default)}, but this does not use it`;
  // A lookup that does not say what happens when nothing matches.
  const unanswered = f => ['find', 'lookup'].includes(f.function) && f.onNoMatch === undefined;
  const warnNoMatch = (name, where) => warn('noMatch', `the lookup "${name}" may find nothing, but ${where} is required`);

  // ---- requests and responses ----
  // "flow" says in which kind of message the mapping being checked is used, if all uses in the integration are the same. Without
  // that, nothing is assumed. "in" are its inputs.
  let flow = {};
  const other = { readOnly: 'request', writeOnly: 'response' };
  /** The called system sets this field, or only wants it in a request. So it has no place in this message. */
  const unexpected = e => e.access !== undefined && other[e.access] === flow.out;
  function usesOf(along, side, name) {
    const message = side === 'target' ? flow.out : flow.in?.get(name.split('.')[0]) ?? (new Set(flow.in?.values()).size === 1 && !flow.in.has(undefined) ? [...flow.in.values()][0] : undefined);
    for (const [i, e] of along.entries()) {
      const what = side === 'target' ? show(along.slice(0, i + 1).map(x => x.id)) : `reads ${[name, ...along.slice(0, i + 1).map(x => x.id)].join('/')}, which`;
      if (e.deprecated === true) report('info', 'compatibility', `${what}${side === 'target' ? ':' : ''} is deprecated`);
      if (!other[e.access]) continue;
      const only = `is only for ${e.access === 'readOnly' ? 'responses ("readOnly")' : 'requests ("writeOnly")'}`;
      if (message === other[e.access]) warn('access', side === 'target' ? `${what}: ${only}, and this is a ${message}` : `${what} ${only}, and "${name}" is from a ${message}`);
    }
  }

  // Can this value be absent, and what has to be there for it?
  const presence = (from, whole, scope) => {
    const base = from ? scopeType({ from }, scope) : null, along = steps(base, whole), absent = base?.absent && !known(scope, from);
    const stepKey = (i, id) => key({ from, path: [...whole.slice(0, i), id] });
    // A field that depends on a value is there for certain if a condition says that it has this value.
    const values = (e, i, r) => range(scope[VALUES] ?? [], stepKey(i, r.rule.by)).some, needed = (e, i) => e.rules?.some(r => { const some = values(e, i, r); return some?.length && some.every(v => r.required.includes(v)); });
    const missing = along.map((e, i) => ((!e.required && !needed(e, i)) || e.nullable) && !known(scope, stepKey(i, e.id)));
    const gone = along.some((e, i) => e.rules?.some(r => { const some = r.only ? values(e, i, r) : undefined; return some && !some.some(v => r.there.includes(v)); }));
    const only = along.flatMap(e => (e.rules ?? []).filter(r => r.depends).map(r => `${r.only ? 'only there' : 'only described'} if ${r.rule.by} is ${shown(r.there)}`));
    // Elements of one oneOf option are present together, unless they are optional within it.
    const gates = along.flatMap((e, i) => {
      if (!missing[i]) return [];
      const own = !e.choice || !e.needed || e.nullable ? [stepKey(i, e.id)] : [];
      const mates = e.choice?.options.find(x => x.includes(e.id));
      return !mates || mates.some(id => known(scope, stepKey(i, id))) ? own : [...own, `one of ${stepKey(i, mates[0])}`];
    });
    if (absent) gates.push(from);
    const tags = along.flatMap((e, i) => e.choice ? [{ key: key({ from, path: [...whole.slice(0, i), e.choice.options.flat()[0]] }), choice: e.choice, option: e.choice.options.findIndex(x => x.includes(e.id)), always: e.needed && !e.nullable && !missing.slice(i + 1).some(Boolean) }] : []);
    return { base, along, absent, optional: missing.some(Boolean), gone, only, gates, tags };
  };
  // A loop or a function gives nothing for a kind that is not there. "default" does, and words can.
  const ofKinds = (operands, scope) => {
    const all = operands.filter(o => o?.from).map(o => presence(o.from, o.path ?? [], scope)).filter(p => p.along.some(e => e.role === 'option'));
    return all.length ? { maybe: all.some(p => p.absent || p.optional), tags: all.flatMap(p => p.tags), gates: all.flatMap(p => p.gates) } : undefined;
  };

  // ---- fields that depend on a value ----
  // One way through a mapping: which conditions hold, and what is known because of it.
  const start = scope => ({ held: new Map(), facts: scope[VALUES] ?? [], present: [], split: new Set() });
  const branch = (cond, holds) => ({ cond, id: JSON.stringify(cond), holds, ...told(cond, holds) });
  const hold = (x, b) => ({ ...x, held: new Map([...x.held, [b.id, b.holds]]), facts: [...x.facts, ...b.facts], present: [...x.present, ...b.holds ? checked(b.cond) : failed(b.cond)] });
  /** Does this branch run on this way? 1: yes. -1: no. 0: it is not known. */
  const runs = (b, x) => {
    if (x.held.has(b.id)) return x.held.get(b.id) === b.holds ? 1 : -1;
    let all = b.exact;
    for (const f of b.facts) {
      const { some, not } = range(x.facts, f.key), fit = some?.filter(v => f.values.includes(v) !== f.not);
      if (fit ? !fit.length : !f.not && f.values.every(v => not.includes(v))) return -1;
      if (fit ? fit.length < some.length : !f.not || !f.values.every(v => not.includes(v))) all = false;
    }
    return all ? 1 : 0;
  };
  /** Is the value of the source there on this way? */
  const onWay = (from, whole, scope) => x => { const p = presence(from, whole, assume(scope, x.present, x.facts)); return p.gone ? 'none' : p.absent || p.optional ? 'maybe' : 'sure'; };
  const filled = (flows, x) => {
    const live = flows.filter(f => !f.on.some(b => runs(b, x) < 0)).map(f => ({ f, there: f.there(x), runs: f.on.every(b => runs(b, x) > 0) })).filter(l => l.there !== 'none');
    return !live.length ? 'none' : live.some(l => l.runs && l.there === 'sure') ? 'sure' : 'maybe';
  };
  // What is not certain at once can be certain in each branch: "if A, fill it, else fill it, too". The same goes for a source of
  // which one of several fields is always there.
  const always = (flows, x, goal, depth = 7) => {
    const now = goal(x);
    if (now !== 'maybe' || !depth) return now;
    const open = flows.flatMap(f => f.on).find(b => !runs(b, x)), rule = open ? undefined : flows.flatMap(f => f.sources ?? []).find(s => !x.split.has(s.id));
    const ways = open ? [true, false].map(h => hold(x, branch(open.cond, h))) : rule ? rule.options.map(present => ({ ...x, split: new Set([...x.split, rule.id]), present: [...x.present, ...present] })) : [];
    const all = ways.map(w => always(flows, w, goal, depth - 1));
    return all.length && all.every(a => a === all[0]) ? all[0] : 'maybe';
  };
  const near = (flows, p, prefix) => flows.filter(f => f.path.length > prefix.length && overlaps(f.path, p));
  /** At least one of the options: all of its fields are filled. */
  const anyFilled = (rule, prefix, flows, scope) => {
    const each = rule.options.map(o => o.map(id => near(flows, [...prefix, id], prefix)));
    return always(each.flat(2), start(scope), x => { const all = each.map(o => { const s = o.map(f => filled(f, x)); return s.every(y => y === 'sure') ? 'sure' : s.includes('none') ? 'none' : 'maybe'; }); return all.includes('sure') ? 'sure' : all.every(a => a === 'none') ? 'none' : 'maybe'; });
  };
  const quoted = values => values.length < 2 ? shown(values) : values.length > 5 ? shown(values) : `${values.slice(0, -1).map(v => JSON.stringify(v)).join(', ')} or ${JSON.stringify(values.at(-1))}`;
  /** Checks each case that the mapping can lead to. Returns the fields that are settled, so that nothing else is said about them. */
  function dependents(type, prefix, rule, flows, scope, skipped) {
    const all = elements(type), at = id => [...prefix, id], by = all.find(e => e.id === rule.by), name = show(at(by.id)), settled = new Set(), found = new Map();
    const ours = all.filter(e => e.rules?.some(r => r.rule === rule)), says = e => e.rules.find(r => r.rule === rule), tell = (what, text, p, v, certain) => { const k = `${what} ${show(p)} ${text}`, f = found.get(k) ?? { what, text, p, values: [], certain: false }; found.set(k, f); if (!f.values.includes(v)) f.values.push(v); f.certain ||= certain; };
    const sets = flows.filter(f => show(f.path) === name);
    if (!sets.length) {
      // Who fills the whole object fills this too. If nobody fills it, the field that decides has its own finding.
      if (flows.some(f => f.path.length <= prefix.length)) return { settled, bad: new Set() };
      const extra = ours.filter(e => says(e).only && near(flows, at(e.id), prefix).length);
      if (!by.required && extra.length && !covers(skipped, at(by.id))) report('warning', 'completeness', `${extra.map(e => show(at(e.id))).join(', ')}: only there for some values of ${name}, which is not mapped`, current?.id, { target: [...base, ...at(by.id)] });
      return { settled, bad: new Set() };
    }
    let unknown = false, only = sets.length === 1 && !sets[0].on.length ? sets[0] : undefined;
    const possible = new Set();
    for (const set of sets) {
      const { from = {} } = set, outside = [...scope[VALUES] ?? [], ...set.on.flatMap(b => b.facts)], known = from.key === undefined ? undefined : range(outside, from.key);
      const listed = 'literal' in from ? from.literal === null ? [] : [from.literal] : known?.some ?? (from.type ? kind(from.type) === 'boolean' ? [true, false] : facts(from.type).enum : undefined), certain = listed !== undefined;
      if (!certain && from.key === undefined) unknown = true;
      if (!certain || listed.length !== 1) only = undefined;
      for (const v of listed ?? rule.cases.flatMap(c => c.values)) {
        if (known?.not.includes(v)) continue;
        possible.add(v);
        let x = start(scope); for (const b of set.on) x = hold(x, b);
        if (from.key !== undefined) x = { ...x, facts: [...x.facts, { key: from.key, values: [v], not: false }] };
        const c = rule.cases.find(c => c.values.includes(v)), sure = certain && ('literal' in from || listed.length === 1);
        for (const e of ours) {
          const p = at(e.id), mine = near(flows, p, prefix), state = always(mine, x, y => filled(mine, y)), r = says(e);
          if (c?.required?.includes(e.id) && state !== 'sure' && !covers(skipped, p) && !unexpected(e)) tell('missing', state === 'none' ? 'not mapped' : 'it can stay empty', p, v, certain);
          if (r.depends && !r.there.includes(v) && (r.only ? state !== 'none' : state === 'sure')) tell(r.only ? 'extra' : 'beside', '', p, v, certain && state === 'sure');
          const option = c?.options?.[e.id], kinds = option && options(e.type);
          if (!kinds) continue;
          const wanted = kinds.find(o => o.id === option);
          for (const o of kinds) if (o !== wanted) { const l = flows.filter(f => covers([[...p, o.id]], f.path)); if (l.length && always(l, x, y => filled(l, y)) !== 'none') tell('kind', `(as ${o.name}) is filled, but the schema wants (as ${wanted.name})`, p, v, sure && !agrees(o.type, wanted.type)); }
          for (const f of flows) if (show(f.path) === show(p) && f.from?.type && !options(f.from.type) && f.there(x) !== 'none' && !f.on.some(b => runs(b, x) < 0) && !agrees(f.from.type, wanted.type)) tell('kind', `gets ${kind(f.from.type)}, but the schema wants (as ${wanted.name})`, p, v, sure && f.on.every(b => runs(b, x) > 0));
        }
      }
    }
    const bad = new Set();
    for (const { what, text, p, values, certain } of found.values()) {
      const when = only ? `${name} is always ${quoted(values)}, ` : `if ${name} is ${quoted(values)}, `, guess = certain ? '' : '. It is not known if it can have this value';
      if (what !== 'beside') bad.add(show(p));
      if (what === 'missing') { if (certain && text === 'not mapped' && !near(flows, p, prefix).length) tally.missing++; report('warning', 'completeness', `${show(p)}: ${when}${only ? 'so ' : ''}this field is required, but ${text}${guess}`, current?.id, { target: [...base, ...p] }); }
      else if (what === 'extra') report('warning', 'completeness', `${show(p)}: ${when}${only ? 'so ' : ''}this field must not be there, but it can be filled${guess}`, current?.id, { target: [...base, ...p] });
      // The schema says nothing about it for this value. It is allowed, so this is no warning.
      else if (what === 'beside') report('info', 'completeness', `${show(p)}: ${when}${only ? 'so ' : ''}the schema allows this field, but does not describe it${guess}`, current?.id, { target: [...base, ...p] });
      else report(certain ? 'error' : 'warning', certain ? 'compatibility' : 'completeness', `${show(p)}: ${when}${only ? 'so ' : ''}${text}${guess}`, current?.id, { target: [...base, ...p] });
    }
    if (unknown) report('info', 'completeness', `${name}: it is not known which value it gets, so it is not certain which fields are needed: ${rule.cases.filter(c => c.required?.length).slice(0, 5).map(c => `${c.required.join(' and ')} for ${quoted(c.values)}`).join('; ') || ours.map(e => e.id).join(', ')}`, current?.id, { target: [...base, ...at(by.id)] });
    // What no case of this mapping has is not missing, and what was said is not said twice.
    for (const e of ours) if (bad.has(show(at(e.id))) || (says(e).depends && !unknown && ![...possible].some(v => says(e).there.includes(v)))) settled.add(show(at(e.id)));
    return { settled, bad };
  }

  // ---- operations; returns { all, sure }: targets possibly filled, and filled in every branch ----
  const show = p => p.join('/') || '(whole target)';
  const covers = (list, p) => list.some(q => q.every((x, i) => x === p[i]));
  const full = (type, prefix, sure) => elements(type).every(e => {
    const p = [...prefix, e.id];
    return !e.required || unexpected(e) || covers(sure, p) || (inner(e.type) && full(e.type, p, sure));
  }) && choices(type).every(c => !c.required || c.options.some(o => used(type, prefix, o, sure)));
  // Is this option of a oneOf completely filled? "maybe": targets copied from a source that can be absent.
  const used = (type, prefix, option, sure, maybe = []) => {
    const done = e => {
      const p = [...prefix, e.id];
      return (covers(sure, p) && !covers(maybe, p)) || (inner(e.type) && sure.some(q => q.length > p.length && covers([p], q) && !(e.role === 'option' && covers(maybe, q))) && full(e.type, p, sure));
    };
    const es = elements(type).filter(e => option.includes(e.id));
    return es.some(done) && es.every(e => !e.needed || done(e));
  };
  // A oneOf in the target can be filled from a oneOf in the source: each source option then has to fill one target option.
  const carried = (type, prefix, c, { sure, maybe, tagged }) => [...new Set(tagged.map(t => t.key))].some(key => {
    const own = tagged.filter(t => t.key === key), source = own[0].choice;
    return source.required && source.options.every((_, n) => {
      const present = own.filter(t => t.option === n && t.always).map(t => t.path);
      return c.options.some(o => used(type, prefix, o, sure, maybe.filter(p => !present.some(q => show(q) === show(p)))));
    });
  });
  const pair = (p, q) => [show(p), show(q)].sort().join(' | ');
  const overlaps = (a, b) => a.every((x, i) => i >= b.length || x === b[i]);
  const kinds = ['map', 'transform', 'forEach', 'use', 'if'];
  function operations(ops, scope, target, stack) {
    const all = [], sure = [], units = [], partial = [];
    const described = [], loops = []; // for the progress counts
    const maybe = [], tagged = [], pairs = new Set(), met = new Map(); // for oneOf; "pairs": targets that can be filled together
    // "half": elements that a used option needs but that can be empty. "gates": what has to be present in the source for a target to be filled.
    // "waiting": a required field of a kind that can be empty. That is right if nothing else of this kind is there then.
    const half = new Map(), gates = [], parts = [], waiting = [];
    // Each value that is written: from where, and in which branches. For the rules that depend on a value.
    const flows = [];
    const apart = (p, q) => tagged.some(a => show(a.path) === show(p) && tagged.some(b => show(b.path) === show(q) && a.key === b.key && a.option !== b.option && !joint(a.choice, a.option, b.option)));
    const add = r => {
      described.push(...r.described ?? []); loops.push(...r.loops ?? []); flows.push(...r.flows ?? []);
      maybe.push(...r.maybe ?? []); tagged.push(...r.tagged ?? []);
      for (const p of r.all) for (const q of all) if (!apart(p, q)) pairs.add(pair(p, q));
      r.pairs?.forEach(x => pairs.add(x)); r.met?.forEach((v, x) => met.set(x, v));
      gates.push(...r.gates ?? []); parts.push({ all: r.all, half: r.half, gates: r.gates ?? [], waiting: r.waiting ?? [] }); waiting.push(...r.waiting ?? []);
      for (const p of r.all) if (all.some(q => overlaps(p, q))) report('error', 'conflict', `${show(p)} is filled more than once`, current?.id, { target: [...base, ...p] });
      all.push(...r.all); sure.push(...r.sure); units.push(...r.units ?? []); partial.push(...r.partial ?? []);
    };
    // An object or a list whose content nobody can check, because the value is described in words or its type is unknown.
    const verify = (from, to, p) => {
      if (kind(from) || !['object', 'list', 'one of several kinds'].includes(kind(to))) return suits(from, to, show(p));
      described.push(p);
      report('info', 'completeness', `${show(p)}: described, not verifiable`, current?.id, { target: [...base, ...p] });
    };
    const write = (p, from) => { usesOf(steps(target, p), 'target'); add({ flows: [{ path: p, on: [], there: from?.there ?? (() => from?.maybe ? 'maybe' : 'sure'), from: from?.from, sources: from?.sources }], all: [p], sure: [p], waiting: from?.waiting, gates: [{ path: p, on: from?.gates ?? [] }], maybe: from?.maybe ? [p] : [], tagged: (from?.tags ?? []).map(t => ({ ...t, path: p })) }); };
    for (const op of ops) guard(() => {
      const outer = current;
      const copy = Boolean(op.map?.fields);
      current = { id: op.id, at: { mapping: outer?.at?.mapping, operation: op.id }, accepted: (op.accepted ?? []).filter(a => copy === Array.isArray(a.target)), used: new Set() };
      try {
        for (const a of op.accepted ?? []) {
          if (copy !== Array.isArray(a.target)) report('error', 'syntax', copy ? `accepted "${a.check}" on a field copy has no "target"` : `accepted "${a.check}" has a "target", which only a field copy needs`);
          if (!codes.includes(a.check)) stop('syntax', `accepted has unknown check "${a.check}"`);
          if (!a.reason?.trim()) stop('syntax', `accepted "${a.check}" has no "reason"`);
        }
        one(op);
        current.accepted.filter(a => !current.used.has(a) && !(current.waits && a.check === 'optionalToRequired')).forEach(a => report('info', 'compatibility', `accepted "${a.check}"${a.target ? ` for ${show(a.target)}` : ''} no longer applies: ${a.reason}`));
      } finally { current = outer; }
    });
    function one(op) {
      const found = kinds.filter(k => op[k] !== undefined);
      if (found.length !== 1) stop('syntax', `unknown operation {${Object.keys(op)}}`);
      const [k] = found, o = op[k];
      if (k === 'if') {
        const branches = [op, ...(op.elseIf ?? [])];
        branches.forEach(b => { need(b, ['if', 'then'], 'if'); condition(b.if, scope); });
        let rest = scope;
        const rs = branches.map(b => {
          const r = operations(b.then, assume(rest, checked(b.if), told(b.if, true).facts), target, stack);
          rest = assume(rest, failed(b.if), told(b.if, false).facts);
          return r;
        });
        rs.push(operations(op.else ?? [], rest, target, stack));
        const flows = rs.flatMap((r, i) => { const on = [...branches.slice(0, i).map(b => branch(b.if, false)), ...branches[i] ? [branch(branches[i].if, true)] : []]; return r.flows.map(f => ({ ...f, on: [...on, ...f.on] })); });
        // An optional object filled inside a branch must be complete in that branch.
        const units = [], partial = [];
        for (const r of rs) for (const p of new Map(r.all.flatMap(p => p.slice(0, -1).map((_, i) => p.slice(0, i + 1))).map(p => [show(p), p])).values()) {
          const e = steps(target, p).at(-1);
          if (!e.required) (full(e.type, p, r.sure) ? units : partial).push(p);
        }
        const paths = [...new Map(rs.flatMap(r => r.all).map(p => [show(p), p])).values()];
        return add({ flows, all: paths, sure: paths.filter(p => rs.every(r => covers(r.sure, p))), units: [...units, ...rs.flatMap(r => r.units)], partial: [...partial, ...rs.flatMap(r => r.partial)],
          described: rs.flatMap(r => r.described), loops: rs.flatMap(r => r.loops), maybe: rs.flatMap(r => r.maybe), pairs: rs.flatMap(r => [...r.pairs]), gates: rs.flatMap(r => r.gates), waiting: rs.flatMap(r => r.waiting), half: new Map(rs.flatMap(r => [...r.half])),
          // A branch that fills the whole object meets the rules inside it.
          met: new Map(rs.flatMap(r => [...r.met]).filter(([x, prefix]) => rs.every(r => r.met.has(x) || covers(r.sure, prefix)))) });
      }
      // "map" and "use" without a target fill the whole item.
      if (k !== 'map' && k !== 'use') need(o, ['target'], k);
      if (o.target?.length === 0) stop('syntax', `${k} has an empty target`);
      const path = o.target ?? [], to = at(target, path), where = show(path);
      let part, given;
      if (k === 'map') {
        need(o, ['source'], 'map');
        const from = operand(o.source, scope);
        // One assignment: does the source fit, and may it be absent where the target is required?
        const assign = (source, sourcePath, targetPath) => {
          const p = [...path, ...targetPath], sources = steps(source, sourcePath ?? []), targets = steps(target, p);
          verify(sources.length ? sources.at(-1).type : source, targets.length ? targets.at(-1).type : target, p);
          if (o.fields) usesOf(sources, 'source', o.source.from);
          const whole = [...(o.source.path ?? []), ...(o.fields ? sourcePath : [])], { base, along, absent, optional, only, gates, tags } = presence(o.source.from, whole, scope), there = onWay(o.source.from, whole, scope);
          if (base?.unanswered && targets.at(-1)?.required) warnNoMatch(o.source.from, show(p));
          if (absent && base.absent === 'null' && !p.length && !whole.length && target && !target.absent) warn('optionalToRequired', `${show(p)}: the entry can be null in the source, but not in the target`);
          const waiting = [], own = targets.slice(0, -1).findLastIndex(e => e.role === 'option');
          if ((absent || optional) && targets.at(-1)?.required) {
            const text = `${show(p)}: optional source, required target${only.length ? ` (the source is ${only.join(', and ')})` : ''}${unusedDefault(along.at(-1))}`;
            if (own < 0) warn('optionalToRequired', text); else { current.waits = true; waiting.push({ path: p, option: p.slice(0, own + 1), on: gates, text, at: { ...current } }); }
          }
          // Of these fields of the source, at least one is always there.
          const parent = base === null ? null : whole.length > 1 ? steps(base, whole.slice(0, -1)).at(-1).type : base, above = key({ from: o.source.from, path: whole.slice(0, -1) });
          const oneIs = parent && whole.length ? others(parent, 'anyOf').filter(r => r.required && r.options.flat().includes(whole.at(-1))).map((r, i) => ({ id: `${above} ${i} ${r.options.join('|')}`, options: r.options.map(x => x.map(id => `${above}/${id}`)) })) : [];
          return { sources: oneIs, maybe: absent || optional, tags, gates, waiting, there, from: { key: key({ from: o.source.from, path: whole }), type: sources.length ? sources.at(-1).type : source } };
        };
        if (!o.fields) {
          if (o.exclude) stop('syntax', 'map has "exclude" but no "fields"');
          const info = o.source.from ? assign(scopeType(o.source, scope), o.source.path, []) : void literalFits(o.source.literal, to, where, steps(target, path).at(-1)?.nullable);
          return write(path, info ?? { from: { literal: o.source.literal } });
        }
        if (!o.fields.length) stop('syntax', 'map has empty "fields"');
        const exclude = o.exclude ?? [];
        exclude.forEach(id => steps(from, [id]));
        for (const f of o.fields) guard(() => {
          need(f, ['source', 'target'], 'field pair');
          if (!f.source.length || !f.target.length) stop('syntax', 'field pair has an empty path');
          current.field = f.target;
          const info = assign(from, f.source, f.target);
          if (exclude.includes(f.source[0])) report('error', 'conflict', `${f.source[0]} is both copied and excluded`);
          write([...path, ...f.target], info);
        });
        current.field = undefined;
        for (const e of elements(from)) {
          if (!exclude.includes(e.id) && !o.fields.some(f => f.source?.[0] === e.id)) report('info', 'completeness', `${e.id} is not in this copy`);
        }
        return;
      } else if (k === 'transform') {
        const nullable = steps(target, path).at(-1)?.nullable, fallback = o.function === 'default' ? [o.inputs?.fallback].flat()[0] : undefined;
        if ('literal' in o) plain(o.literal);
        if ('literal' in o && !('function' in o || 'instruction' in o || 'expression' in o)) { literalFits(o.literal, to, where, nullable); given = { literal: o.literal }; }
        else {
          const type = result(o, scope, where);
          if (o.expression && ['object', 'list', 'one of several kinds'].includes(kind(to))) stop('syntax', `${where}: an expression gives one simple value, and this is ${kind(to) === 'one of several kinds' ? 'a value of several kinds' : `${kind(to) === 'object' ? 'an' : 'a'} ${kind(to)}`}`);
          verify(type, to, path); given = { type };
        }
        if (o.function && o.function !== 'default') part = ofKinds(Object.values(o.inputs ?? {}).flat(), scope);
        if (part?.maybe && steps(target, path).at(-1)?.required && !steps(target, path).slice(0, -1).some(e => e.role === 'option')) warn('optionalToRequired', `${where}: optional source, required target`);
        // The fallback also ends up in the target.
        if (fallback?.literal === null && nullable === false) literalFits(null, to, where, false);
        else if (fallback && 'literal' in fallback && kind(literalType(fallback.literal)) === kind(to)) literalFits(fallback.literal, to, where);
        // "default" already says what to do with an absent value.
        if (o.function && o.function !== 'default' && steps(target, path).at(-1)?.required) {
          if (unanswered(o)) warnNoMatch(o.function, where);
          const names = Object.values(o.inputs ?? {}).flat().map(x => x.from).filter(n => n && scopeType({ from: n }, scope)?.unanswered);
          new Set(names).forEach(n => warnNoMatch(n, where));
        }
      } else if (k === 'forEach') {
        need(o, ['source', 'as', 'operations'], 'forEach');
        const outer = base;
        try {
          base = [...base, ...path];
          const source = operand(o.source, scope), [x, y] = [source, to].map(t => resolve(t)?.array);
          if (x && y) tell(counted({ ...x, uniqueItems: undefined }, y), where);
          complete(o, define(scope, o.as, itemType(source, 'forEach source')), itemType(to, where), stack);
        } finally { base = outer; }
        part = ofKinds([o.source], scope);
        if (part?.maybe && steps(target, path).at(-1)?.required && !steps(target, path).slice(0, -1).some(e => e.role === 'option')) warn('optionalToRequired', `${where}: optional source, required target`);
        loops.push(path);
      } else {
        need(o, ['mapping', 'inputs'], 'use');
        const m = mappings.get(o.mapping) ?? stop('reference', `mapping ${o.mapping} does not exist`);
        if (home.get(m).doc !== home.get(mappings.get(stack[0])).doc) stop('reference', `mapping ${m.id} is in another file; "use" works within one file`);
        if (stack.includes(m.id)) stop('reference', `mapping ${m.id} eventually uses itself`);
        for (const s of m.schemas ?? []) {
          const mine = view.versions.get(s.document);
          if (mine && mine !== s.version) stop('reference', `${m.id} uses ${s.document} ${s.version}, but its caller uses ${mine}`);
        }
        need(o.inputs, m.inputs.map(i => i.name), `use of ${m.id}`);
        m.inputs.forEach(i => {
          const given = o.inputs[i.name], where = `${m.id} input ${i.name}`;
          suits(operand(given, scope), named(i.type), where);
          if (i.required !== false && given?.from && presence(given.from, given.path ?? [], scope).absent) warn('optionalToRequired', `${where}: "${given.from}" can be missing, but this input is always there`);
        });
        suits(named(m.output), to, where);
        mapping(m, stack);
      }
      write(path, given ? { ...part, from: given } : part);
    }
    // Something else of the same kind can be there without the required field.
    parts.forEach((x, i) => x.waiting.forEach(w => {
      const inside = g => w.option.every((s, n) => s === g.path[n]) && !covers([w.path], g.path);
      if (w.done || !parts.some((y, j) => i !== j && y.gates.some(g => inside(g) && !w.on.every(k => g.on.includes(k))))) return;
      const outer = current;
      try { w.done = true; current = w.at; warn('optionalToRequired', w.text); } finally { current = outer; }
    }));
    // Which required oneOf rules are met here? Remembered per branch, so an "if" may fill another option in each branch.
    for (const prefix of new Map([[], ...all.flatMap(p => p.map((_, i) => p.slice(0, i)))].map(p => [show(p), p])).values()) {
      const type = at(target, prefix);
      choices(type).forEach((c, i) => {
        if (c.options.some(o => used(type, prefix, o, sure, maybe)) || carried(type, prefix, c, { sure, maybe, tagged })) met.set(`${show(prefix)} ${i}`, prefix);
        // When an option is used, is each element it needs filled too?
        if (inner(type).union === undefined) for (const option of c.options) {
          const paths = option.map(id => [...prefix, id]), inside = q => paths.some(p => covers([p], q));
          const users = parts.filter(x => x.all.some(inside));
          for (const e of elements(type).filter(e => e.needed && option.includes(e.id))) {
            const p = [...prefix, e.id], name = `${show(p)} ${i}`;
            const own = gates.filter(g => show(g.path) === show(p)), others = gates.filter(g => inside(g.path) && !covers([p], g.path));
            const filled = sure.some(q => covers([p], q)) && own.every(g => others.every(x => g.on.every(k => x.on.includes(k))));
            const branches = users.length > 0 && users.every(x => x.half);
            if (branches && !users.some(x => x.half.has(name))) continue;
            if (users.length && !filled) half.set(name, { path: p, option: paths });
          }
        }
      });
    }
    return { all, sure, units, partial, described, loops, maybe, pairs, met, gates, half, waiting, flows };
  }

  // ---- completeness, including "notMapped" ----
  // What each mapping and each loop can read, by its ID: the type of every name. A row or a group has the types of its own names.
  const scopes = new Map();
  const progress = new Map(), zero = () => ({ mapped: 0, some: 0, described: 0, missing: 0, skipped: 0 });
  let tally = zero(); // target fields of the mapping being checked
  function complete(owner, scope, target, stack) {
    scope = letValues(owner.let, scope);
    scopes.set(current.id, { ...scope });
    const { all, sure, units, partial, described, loops, pairs, met, half, flows } = operations(owner.operations, scope, target, stack);
    const skipped = [];
    for (const n of owner.notMapped ?? []) guard(() => {
      need(n, ['target'], 'notMapped');
      if (!n.reason?.trim()) stop('syntax', 'notMapped has no "reason"');
      steps(target, n.target);
      if (all.some(p => overlaps(p, n.target))) stop('conflict', `${show(n.target)} is filled but marked notMapped`);
      skipped.push(n.target);
    });
    const open = [...skipped]; // optional or notMapped targets that stay empty
    const among = (list, p) => list.some(q => show(q) === show(p));
    const settled = new Set(), bad = new Set(), ruled = new Set();
    const atLeast = (type, prefix) => others(type, 'anyOf').forEach(r => {
      if (!r.required || flows.some(f => f.path.length <= prefix.length) || r.options.every(o => o.some(id => covers(skipped, [...prefix, id])))) return;
      const state = anyFilled(r, prefix, flows, scope);
      if (state === 'sure') return;
      if (state === 'none') tally.missing++;
      report('warning', 'completeness', `at least one is required but ${state === 'none' ? 'not mapped' : 'filled only in some cases'}: ${r.options.map(o => [...prefix, o.join(' + ')].join('/')).join(' or ')}`, current?.id, { target: [...base, ...prefix] });
    });
    // The objects that something is written into, also those that can be left out.
    for (const prefix of new Map([[], ...all.flatMap(p => p.map((_, i) => p.slice(0, i)))].map(p => [show(p), p])).values()) guard(() => {
      if (!all.some(p => p.length > prefix.length && covers([prefix], p))) return;
      const type = at(target, prefix);
      ruled.add(show(prefix));
      for (const rule of others(type, 'when')) { const r = dependents(type, prefix, rule, flows, scope, skipped); r.settled.forEach(p => settled.add(p)); r.bad.forEach(p => bad.add(p)); }
      atLeast(type, prefix);
    });
    const walk = (type, prefix) => {
      if (!ruled.has(show(prefix))) atLeast(type, prefix);
      choices(type).forEach((c, i) => alternatives(type, prefix, c, i));
      elements(type).forEach(e => field(e, prefix, (e.choice && met.has(`${show(prefix)} ${choices(type).indexOf(e.choice)}`)) || (e.rules && !bad.has(show([...prefix, e.id])))));
    };
    const alternatives = (type, prefix, c, i) => {
      const kinds = inner(type).union !== undefined, some = kinds && c.options.length > 6 ? c.options.slice(0, 5) : c.options;
      const text = some.map(o => [...prefix, o.join(' + ')].join('/')).join(' or ') + (some === c.options ? '' : ` or ${c.options.length - some.length} more`);
      const inside = c.options.map(o => all.filter(p => o.some(id => overlaps([...prefix, id], p) && p.length > prefix.length)));
      const both = inside.some((a, n) => a.length > 0 && inside.slice(n + 1).some((b, k) => b.length > 0 && !joint(c, n, n + 1 + k) && a.some(p => b.some(q => pairs.has(pair(p, q))))));
      if (both) report('warning', 'completeness', `only one is allowed, but more than one can be filled: ${kinds ? c.options.filter((_, n) => inside[n].length).map(o => [...prefix, o[0]].join('/')).join(' and ') : text}`, current?.id, { target: [...base, ...prefix] });
      const unmet = c.required && !met.has(`${show(prefix)} ${i}`);
      // The two warnings around this one already say it for a required oneOf, or for one that can be used twice.
      if (!both && !unmet) for (const [name, { path: p, option }] of half) {
        if (name !== `${show(p)} ${i}` || show(p.slice(0, -1)) !== show(prefix) || covers(skipped, p)) continue;
        if (!all.some(q => covers([p], q))) tally.missing++;
        const by = option.filter(q => show(q) !== show(p) && all.some(x => covers([q], x))).map(show).join(' or ');
        report('warning', 'completeness', `${show(p)} is required when ${by} is used, but ${all.some(q => covers([p], q)) ? 'it can stay empty' : 'not mapped'}`, current?.id, { target: [...base, ...p] });
      }
      if (unmet && !c.options.every(o => o.some(id => covers(skipped, [...prefix, id])))) {
        if (!inside.some(a => a.length)) tally.missing++;
        report('warning', 'completeness', `one is required but ${inside.some(a => a.length) ? 'filled only in some cases' : 'not mapped'}: ${text}`, current?.id, { target: [...base, ...prefix] });
      }
    };
    // "chosen": this element belongs to a oneOf that is filled in every case, possibly with another option.
    const field = (e, prefix, chosen) => {
      const p = [...prefix, e.id];
      const inside = all.some(q => q.length > p.length && overlaps(p, q)), object = inner(e.type);
      // An object filled as a whole in one branch and field by field in another is counted by its fields.
      const byField = object && inside && !covers(sure, p);
      // A list filled by a "forEach" is counted by the fields of its items.
      if (!byField && covers(all, p) && !covers(loops, p)) tally[covers(described, p) ? 'described' : covers(sure, p) || chosen ? 'mapped' : 'some']++;
      if (covers(skipped, p)) tally.skipped++;
      if (covers(sure, p) || covers(skipped, p)) return;
      if (!e.required && among(units, p) && !among(partial, p)) {
        tally.some += all.filter(q => q.length > p.length && overlaps(p, q) && !covers(loops, q)).length;
        return;
      }
      if (e.required && unexpected(e) && !inside && !covers(all, p)) {
        open.push(p);
        return report('info', 'completeness', `${show(p)} is required, but only for ${e.access === 'readOnly' ? 'responses' : 'requests'}, so it is not expected here`, current?.id, { target: [...base, ...p] });
      }
      if (object && (inside || (e.required && !covers(all, p)))) walk(e.type, p);
      else if (e.required) {
        if (!covers(all, p)) tally.missing++;
        report('warning', 'completeness', `${show(p)} is required but ${covers(all, p) ? 'filled only in some cases' : 'not mapped'}`, current?.id, { target: [...base, ...p] });
      } else if (!covers(all, p)) {
        open.push(p);
        // The oneOf warning already covers a required one; without it, another option may be in use.
        const only = e.rules?.find(r => r.depends);
        if (settled.has(show(p))) return;
        if (only) return report('info', 'completeness', `${show(p)} is not mapped. It is only ${only.only ? 'there' : 'described'} if ${show([...prefix, only.rule.by])} is ${quoted(only.there)}`, current?.id, { target: [...base, ...p] });
        if (!e.choice || (!e.choice.required && !e.choice.options.flat().some(id => all.some(q => overlaps([...prefix, id], q))))) {
          report('info', 'completeness', `${show(p)} is optional and not mapped${e.default === undefined ? '' : `; the schema declares the default ${JSON.stringify(e.default)}`}`, current?.id, { target: [...base, ...p] });
        }
      }
    };
    // Something that fills the whole target, such as a "use" without a target, counts once.
    if (!covers(all, []) || all.length > 1) walk(target, []);
    else if (!covers(loops, [])) {
      const always = covers(sure, []);
      tally[covers(described, []) ? 'described' : always ? 'mapped' : 'some']++;
      if (!always && inner(target)) report('warning', 'completeness', `${show([])} is filled only in some cases`);
    }
    return open;
  }
  /** For each mapping of the integration: what kind of message it fills, and from which kind each input is. Undefined if it is not always the same. */
  function messagesOf(doc) {
    const kinds = new Map(), calls = new Map(), found = new Map(), list = x => Array.isArray(x) ? x : [], name = k => ({ request: 'request', response: 'response', error: 'response' })[k];
    for (const s of list(doc?.systems)) for (const i of list(s?.interfaces)) for (const m of list(i?.messages)) for (const p of list(m?.parts)) kinds.set(`${i.id} ${p?.id}`, name(m.kind));
    const each = (all, see) => { for (const c of list(all)) if (c) { see(c); each(c.calls, see); } };
    each(doc?.flow?.calls, c => calls.set(c.id, c));
    each(doc?.flow?.calls, c => {
      for (const f of list(c.fills)) if (f?.mapping !== undefined) {
        const now = { out: kinds.get(`${c.interface} ${f.part}`), in: new Map(Object.entries(f.inputs ?? {}).map(([k, s]) => [k, kinds.get(`${calls.get(s?.call)?.interface} ${s?.part}`)])) }, was = found.get(f.mapping);
        if (was) { if (was.out !== now.out) was.out = undefined; for (const k of new Set([...was.in.keys(), ...now.in.keys()])) if (was.in.get(k) !== now.in.get(k)) was.in.set(k, undefined); } else found.set(f.mapping, now);
      }
    });
    return found;
  }
  const unfilled = new Map(); // mapping ID -> targets it leaves empty
  // The fields a mapping reads directly from one of its inputs.
  function reads(m, input) {
    const found = [];
    (function visit(x) {
      if (!x || typeof x !== 'object') return;
      if (x.source?.from === input && x.fields) return x.fields.forEach(f => found.push([...(x.source.path ?? []), ...(f.source ?? [])]));
      if (x.from === input) found.push(x.path ?? []);
      Object.values(x).forEach(visit);
    })([m.let, m.operations]);
    return found;
  }
  function mapping(m, stack = []) {
    need(m, ['schemas', 'inputs', 'output', 'operations'], `mapping ${m.id}`);
    const outer = [view, current, tally, base, flow];
    try {
      current = { id: m.id, at: { mapping: m.id }, accepted: [], used: new Set() };
      view = schemas(m, home.get(m).dir);
      tally = zero(); base = [];
      // One that is used by another one gets its values from there, so only the direction of its result is the same.
      flow = stack.length ? { out: flow.out, in: new Map(m.inputs.map(i => [i.name, new Set(flow.in?.values()).size === 1 ? [...flow.in.values()][0] : undefined])) } : messages.get(m.id) ?? {};
      for (const [n, i] of m.inputs.entries()) {
        if (typeof i.name !== 'string' || !i.name.trim()) report('error', 'syntax', 'an input has no name');
        else if (i.name.includes('.')) report('error', 'syntax', `the name "${i.name}" contains a dot`);
        if (m.inputs.findIndex(x => x.name === i.name) < n) report('error', 'syntax', `two inputs are called "${i.name}"`);
        if (i.required !== undefined && typeof i.required !== 'boolean') report('error', 'syntax', `input "${i.name}": "required" must be true or false`);
      }
      // Everything that is read from an input that can be missing can be missing, too.
      const open = complete(m, Object.fromEntries(m.inputs.map(i => [i.name, i.required === false ? { ...named(i.type), absent: true } : named(i.type)])), named(m.output), [...stack, m.id]);
      if (!stack.length) { unfilled.set(m.id, open); progress.set(m.id, tally); }
    } finally { [view, current, tally, base, flow] = outer; }
  }
  const messages = messagesOf(integration);
  bmdl.mappings.forEach(m => guard(() => mapping(m)));

  // What keeps a structure from being passed on as it is. The two schemas have different IDs, so fields are compared by name.
  const alike = (t, c) => c.options.map(o => o.map(id => elements(t).find(e => e.id === id).name).sort().join(' + ')).sort().join(', ');
  /** What a rule by a value asks of the target, and the source does not promise. */
  function ruleGaps(from, to, rule, x, y) {
    const by = y.find(e => e.id === rule.by), its = x.find(e => e.name === by.name), named = id => y.find(e => e.id === id).name, out = [];
    if (!its) return [];
    const possible = its.type ? facts(its.type).enum : undefined, source = others(from, 'when').find(r => r.by === its.id);
    // A field that must not be there for some values, and the source does not say this.
    for (const id of rule.only ?? []) { const e = x.find(e => e.name === named(id)), limits = e?.rules?.find(r => r.rule === source), allowed = casesOf(rule, id).there; if (e && (!limits?.only || limits.there.some(v => !allowed.includes(v)))) out.push(`${e.name} must not be there unless ${by.name} is ${quoted(allowed)}, and the source does not say this`); }
    for (const c of rule.cases) for (const v of c.values) {
      if (possible && !possible.includes(v)) continue;
      const same = source?.cases.find(d => d.values.includes(v)), missing = (c.required ?? []).map(named).filter(n => { const e = x.find(e => e.name === n); return e && !e.required && !same?.required?.includes(e.id); });
      if (missing.length) out.push(`${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} required if ${by.name} is ${JSON.stringify(v)}, and the source does not say this`);
      for (const [id, o] of Object.entries(c.options ?? {})) { const e = x.find(e => e.name === named(id)), t = options(y.find(e => e.id === id).type)?.find(k => k.id === o), mine = e && options(e.type)?.find(k => k.id === same?.options?.[e.id]); if (e && t && options(e.type) && (!mine || differences(mine.type, t.type, [], new Set(), false).length)) out.push(`${e.name} has to be (as ${t.name}) if ${by.name} is ${JSON.stringify(v)}, and the source does not say this`); }
    }
    return out;
  }
  function differences(from, to, where = [], seen = new Set(), limited = true) {
    const pair = `${from.ref?.definition} ${to.ref?.definition}`;
    if (from.ref && to.ref) { if (seen.has(pair)) return []; seen = new Set([...seen, pair]); }
    const [a, b] = [kind(from), kind(to)], here = where.join('/') || 'the whole part';
    if (!a || !b) return [];
    // Every kind of the source has to be one of the target, by its name or by what it is.
    if (options(from) || options(to)) {
      const [x, y] = [from, to].map(t => options(t) ?? [{ type: t }]), same = (p, q) => !differences(p.type, q.type, where, seen, false).length;
      const strict = options(from) && options(to) && resolve(from).union.kind === 'anyOf' && resolve(to).union.kind !== 'anyOf' && x.some((_, i) => x.some((_, j) => i < j && joint(choices(from)[0], i, j)));
      return [
        ...x.filter(p => !y.some(q => same(p, q))).flatMap(p => { const q = p.name && y.find(q => q.name === p.name); return q ? differences(p.type, q.type, [...where, `(as ${p.name})`], seen) : [`${here} can be ${p.name ? `"${p.name}"` : kind(p.type)} in the source, and the target has no such kind`]; }),
        // Which kind of the target takes which one of the source is only certain by its name.
        ...limited ? x.flatMap(p => { const q = y.find(q => q.name === p.name && same(p, q)); return q ? differences(p.type, q.type, [...where, `(as ${p.name})`], seen) : []; }) : [],
        ...strict ? [`several kinds of ${here} can be there together in the source, but only one in the target`] : [],
      ];
    }
    if (a === 'list' && b === 'list' && nullItems(from, to)) return [`an entry of ${here} can be null in the source but not in the target`, ...differences(resolve(from).array.items, resolve(to).array.items, where, seen, limited)];
    if (a !== b && !(a === 'integer' && b === 'decimal')) return [`${here} is ${a} in the source and ${b} in the target`];
    const conflict = ({ never, may }) => [...never.map(t => `${here} can never fit: ${t}`), ...may.map(t => `${here} may not fit: ${t}`)];
    if (a === 'list') return [...limited ? conflict(counted(resolve(from).array, resolve(to).array)) : [], ...differences(resolve(from).array.items, resolve(to).array.items, where, seen, limited)];
    if (a !== 'object') return limited ? conflict(against(from, to)) : [];
    const [x, y] = [elements(from), elements(to)], p = e => [...where, e.name].join('/');
    return [
      ...x.filter(e => !y.some(t => t.name === e.name)).map(e => `${p(e)} is not in the target`),
      ...y.flatMap(t => {
        const e = x.find(e => e.name === t.name);
        if (!e) return [`${p(t)} is not in the source`];
        return [
          ...!e.required && t.required ? [`${p(t)} is optional in the source and required in the target${unusedDefault(e)}`] : [],
          ...e.nullable && !t.nullable ? [`${p(t)} can be null in the source but not in the target`] : [],
          ...differences(e.type, t.type, [...where, t.name], seen, limited),
        ];
      }),
      ...choices(to).filter(c => !choices(from).some(d => alike(from, d) === alike(to, c) && (d.required || !c.required)))
        .map(c => `the rule "one of ${alike(to, c)}" in ${here} is not in the source`),
      ...others(to, 'anyOf').filter(c => c.required && !others(from, 'anyOf').some(d => d.required && d.options.every(o => { const has = o.map(id => x.find(e => e.id === id)?.name); return c.options.some(p => p.every(id => has.includes(y.find(e => e.id === id).name))); })) && !c.options.some(o => o.every(id => x.find(e => e.name === y.find(t => t.id === id).name)?.required)))
        .map(c => `the rule "at least one of ${alike(to, c)}" in ${here} is not in the source`),
      ...others(to, 'when').flatMap(c => ruleGaps(from, to, c, x, y).map(t => `${here}: ${t}`)),
    ];
  }

  // ---- the integration: systems with their interfaces, and the calls between them ----
  function integrate(doc) {
    need(doc, ['id', 'version', 'schemas', 'systems', 'flow'], 'integration');
    const own = id => unique(id, { key: 'integration', id: 'integration' });
    view = schemas(doc, root, guard);
    const systems = new Set(), interfaces = new Map();
    // A part without a schema is not finished; one with a wrong schema has an error.
    const typeOfPart = p => {
      if (p.schema === undefined) { report('warning', 'completeness', 'no schema is assigned yet', p.id); return null; }
      need(p.schema, ['document', 'definition'], 'the schema');
      return named(p.schema);
    };
    for (const s of doc.systems) {
      need(s, ['id', 'name'], 'system'); own(s.id); systems.add(s.id);
      for (const i of s.interfaces ?? []) guard(() => {
        current = { id: i.id, at: { interface: i.id }, accepted: [], used: new Set() };
        need(i, ['id', 'name', 'messages'], 'interface'); own(i.id);
        const parts = new Map();
        interfaces.set(i.id, parts);
        // The status says which response or error came back, so it belongs to the interface and not to one message.
        if (i.status) guard(() => {
          need(i.status, ['id'], 'the status'); own(i.status.id);
          if (!i.messages.some(m => m.kind !== 'request')) report('error', 'syntax', 'has a status but no response or error', i.id);
          parts.set(i.status.id, { message: 'status', type: null });
          current.id = current.at.part = i.status.id;
          parts.get(i.status.id).type = typeOfPart(i.status);
        });
        Object.assign(current, { id: i.id, at: { interface: i.id } });
        if (i.messages.filter(m => m.kind === 'request').length > 1) report('error', 'syntax', 'has more than one request', i.id);
        for (const m of i.messages) guard(() => {
          Object.assign(current, { id: i.id, at: { interface: i.id } });
          if (!['request', 'response', 'error'].includes(m.kind)) stop('syntax', `unknown message kind "${m.kind}"`);
          for (const p of m.parts ?? []) guard(() => {
            Object.assign(current, { id: i.id, at: { interface: i.id } });
            need(p, ['id', 'kind'], 'a part'); own(p.id);
            current.id = current.at.part = p.id;
            if (!['payload', 'headers', 'pathParameters', 'queryParameters'].includes(p.kind)) report('info', 'syntax', `part kind "${p.kind}" is not supported`, p.id);
            parts.set(p.id, { message: m.kind, type: null });
            parts.get(p.id).type = typeOfPart(p);
          });
        });
      });
    }
    current = null;
    need(doc.flow, ['startedBy', 'calls'], 'flow');
    if (!systems.has(doc.flow.startedBy)) report('error', 'reference', `system ${doc.flow.startedBy} does not exist`, doc.id);
    // All call IDs, so that a source can be told apart from one that exists but is not available yet.
    const calls = new Map();
    (function collect(list) {
      for (const c of list) guard(() => { need(c, ['id', 'interface'], 'call'); own(c.id); calls.set(c.id, c); collect(c.calls ?? []); });
    })(doc.flow.calls);
    const at = (c, kinds) => [...interfaces.get(c.interface) ?? []].filter(([, p]) => kinds.includes(p.message)).map(([id]) => `${c.id}/${id}`);

    const counts = { mapped: 0, unchanged: 0, undecided: 0, missing: 0, skipped: 0 };
    const needs = new Map(); // call -> calls next to it whose results its request uses
    function visit(c, parent, siblings) {
      const parts = interfaces.get(c.interface);
      if (!parts) return report('error', 'reference', `interface ${c.interface} does not exist`, c.id);
      const [before, inside] = ['request', 'response'].map(message => originsOf(message, c, parent, siblings).flatMap(([from, kinds]) => at(from, kinds)));
      const done = new Set();
      const claim = id => {
        const part = parts.get(id) ?? stop('reference', `${id} is not a part of ${c.interface}`);
        if (done.has(id)) stop('conflict', `${id} is filled or marked notMapped more than once`);
        done.add(id);
        return part;
      };
      const same = (part, type, where) => {
        if (part.type && part.type.ref.definition !== type.definition) report('warning', 'compatibility', `${where}: ${part.type.ref.definition} does not fit ${type.definition}`);
      };
      const origin = (source, part, where) => {
        need(source, ['call', 'part'], where);
        const from = interfaces.get(calls.get(source.call)?.interface)?.get(source.part) ?? stop('reference', `${where}: ${source.call} has no part ${source.part}`);
        if (!(part.message === 'request' ? before : inside).includes(`${source.call}/${source.part}`)) stop('reference', `${where}: ${source.part} of ${source.call} is not available here`);
        if (part.message === 'request' && siblings.some(e => e.id === source.call)) needs.get(c.id).add(source.call);
        return from;
      };
      current = { id: c.id, at: { call: c.id }, accepted: [], used: new Set() };
      needs.set(c.id, new Set());
      for (const f of c.fills ?? []) guard(() => {
        current.at = { call: c.id, part: f.part };
        need(f, ['part'], 'fill');
        if ((f.mapping === undefined) === (f.unchanged === undefined)) stop('syntax', `fill of ${f.part} needs either "mapping" or "unchanged"`);
        const part = claim(f.part);
        if (f.unchanged) {
          if (f.inputs) stop('syntax', `fill of ${f.part} is "unchanged" and cannot have "inputs"`);
          const from = origin(f.unchanged, part, `${f.part} unchanged`);
          if (from.type && part.type) differences(from.type, part.type).forEach(d => report('warning', 'compatibility', `${f.part} is marked unchanged, but ${d}`));
          counts.unchanged++;
          return;
        }
        if (missingFile && !mappings.has(f.mapping)) return; // probably in the file that could not be read
        const m = mappings.get(f.mapping) ?? stop('reference', `mapping ${f.mapping} does not exist`);
        for (const s of m.schemas ?? []) {
          const mine = view.versions.get(s.document);
          if (mine && mine !== s.version) stop('reference', `${m.id} uses ${s.document} ${s.version}, but the integration uses ${mine}`);
        }
        same(part, m.output, `${f.part} from ${m.id}`);
        const undecided = m.inputs.filter(i => f.inputs?.[i.name] === undefined);
        undecided.forEach(i => report('warning', 'completeness', `${f.part}: the origin of "${i.name}" is not decided yet`));
        counts[undecided.length ? 'undecided' : 'mapped']++;
        for (const [name, source] of Object.entries(f.inputs ?? {})) guard(() => {
          const input = m.inputs.find(i => i.name === name) ?? stop('reference', `${m.id} has no input "${name}"`);
          const from = origin(source, part, `input "${name}"`);
          same(from, input.type, `input "${name}" of ${m.id}`);
          const by = calls.get(source.call).fills?.find(x => x.part === source.part)?.mapping;
          for (const p of unfilled.get(by) ?? []) if (reads(m, name).some(r => covers([p], r))) report('warning', 'completeness', `${m.id} reads ${show(p)} from ${source.part}, but ${by} does not fill it`);
        });
      });
      for (const n of c.notMapped ?? []) guard(() => {
        current.at = { call: c.id, part: n.part };
        need(n, ['part'], 'notMapped');
        if (!n.reason?.trim()) stop('syntax', 'notMapped has no "reason"');
        claim(n.part);
        counts.skipped++;
      });
      // The system that starts the flow makes the first request itself, and a system that calls nothing makes its own
      // response, so nothing has to be mapped into them.
      for (const [id, p] of parts) {
        if (done.has(id) || (p.message === 'request' ? !parent : !c.calls?.length)) continue;
        const optional = p.type && inner(p.type) && elements(p.type).every(e => !e.required) && !choices(p.type).some(c => c.required) && !others(p.type, 'anyOf').some(c => c.required);
        if (!optional) counts.missing++;
        report(optional ? 'info' : 'warning', 'completeness', `${id} has no mapping`, c.id, { part: id });
      }
      visitAll(c.calls ?? [], c);
    }
    // Calls that need each other's results cannot work in any order.
    function visitAll(list, parent) {
      list.forEach(c => visit(c, parent, list));
      const reach = (id, seen = new Set()) => { for (const n of needs.get(id) ?? []) if (!seen.has(n)) { seen.add(n); reach(n, seen); } return seen; };
      for (const c of list) {
        const ring = list.filter(e => reach(c.id).has(e.id) && reach(e.id).has(c.id));
        if (ring[0] === c) report('error', 'reference', `${ring.map(e => e.id).join(' and ')} need each other's results, so no order can work`, doc.id);
      }
    }
    visitAll(doc.flow.calls, null);
    current = null;
    progress.set(doc.id, counts);
  }
  if (integration) guard(() => integrate(integration));
  return Object.defineProperties(findings, { progress: { value: progress }, scopes: { value: scopes } });
}
