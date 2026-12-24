// Checks the BMDL draft without interpreting it: no payload is read or mapped.
// Run: node check.mjs [folder]   report on one example, by default the one in this folder
//      node check.mjs --test     check all examples and confirm that each agreed rule is reported
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const here = new URL('.', import.meta.url).pathname;
const load = (folder = '.') => {
  const dir = path.resolve(here, folder), files = new Map();
  // The path is relative to the file that contains it; undefined if the file cannot be read.
  const open = (p, base = dir) => {
    const f = path.join(base, p);
    if (!files.has(f)) try { files.set(f, JSON.parse(fs.readFileSync(f, 'utf8'))); } catch { files.set(f, undefined); }
    return files.get(f);
  };
  const all = (ending, base = dir) => fs.readdirSync(base).filter(f => f.endsWith(ending)).sort().map(f => open(f, base) ?? assert.fail(`${path.join(base, f)} is not valid JSON`));
  const integration = fs.existsSync(path.join(dir, 'integration.json')) ? open('integration.json') ?? assert.fail('integration.json is not valid JSON') : undefined;
  const bmdls = all('.bmdl.json');
  const exists = (p, base = dir) => fs.existsSync(path.join(base, p));
  // Every file in this folder and its subfolders, for one that is no longer at its path.
  const tree = base => fs.readdirSync(base, { withFileTypes: true }).flatMap(e => e.name.startsWith('.') || e.name === 'node_modules' ? []
    : e.isDirectory() ? tree(path.join(base, e.name)) : e.isFile() ? [path.join(base, e.name)] : []);
  let everything;
  const search = ending => (everything ??= tree(dir).sort()).filter(f => f.endsWith(ending));
  return { dir, udm: all('.udm.json'), bmdls, bmdl: bmdls[0], integration, open, exists, search, all, files };
};

function check({ dir: root, udm: local, bmdls, integration, open, exists, search, all: allIn }) {
  const findings = [];
  let current = null; // operation or mapping being checked: { id, accepted, used }
  const report = (severity, rule, text, id = current?.id) => {
    const message = id ? `${id}: ${text}` : text;
    if (!findings.some(f => f.rule === rule && f.message === message)) findings.push({ severity, rule, message });
  };
  // Compatibility warnings carry a code, so the operation they belong to can accept them with a reason.
  const codes = ['typeMismatch', 'notAList', 'optionalToRequired', 'comparison', 'noMatch', 'literalValue'];
  const warn = (code, message) => {
    // In a field copy, "current.field" is the target of the pair being checked, and an entry covers only the pair it names.
    const a = current?.accepted.find(x => x.check === code && (x.target === undefined || (current.field && show(x.target) === show(current.field))));
    if (!a) return report('warning', 'compatibility', `${message} [${code}]`);
    current.used.add(a);
    report('accepted', 'compatibility', `${message} [${code}]: ${a.reason}`);
  };
  const stop = (rule, message) => { throw Object.assign(new Error(message), { rule, id: current?.id }); };
  // An error stops only the part being checked, so later problems are still found.
  const guard = (fn, fallback) => {
    try { return fn(); } catch (e) {
      if (!e.rule) throw e;
      report('error', e.rule, e.message, e.id);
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
    const { doc, file, moved, found } = place(s, base, ending), from = f => path.relative(base, f).split(path.sep).join('/');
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
    if (clash) report('error', 'syntax', `duplicate id ${id}`);
    seen.add(owner.key);
  };
  const usable = new Set(); // the valid oneOf rules
  for (const doc of udm) guard(() => {
    need(doc, ['id', 'version'], `UDM document ${doc.id}`);
    const key = `${doc.id}@${doc.version}`, defs = new Map();
    if (docs.has(key)) stop('syntax', `${doc.id} has two documents with version ${doc.version}`);
    docs.set(key, { id: doc.id, defs });
    for (const d of doc.definitions) {
      unique(d.id, { key, id: doc.id }); defs.set(d.id, { ...d, doc: doc.id });
      if (d.type.object?.elements.filter(e => e.role === 'text').length > 1) report('error', 'syntax', 'has more than one element with the role "text"', d.id);
      d.type.object?.elements.forEach(e => {
        if (!e.role) report('error', 'syntax', 'has no "role"', e.id);
        else if (!['property', 'element', 'attribute', 'text'].includes(e.role)) report('info', 'syntax', `role "${e.role}" is not supported`, e.id);
        unique(e.id, { key, id: doc.id });
        for (const k of ['required', 'nullable']) if (typeof e[k] !== 'boolean') report('error', 'syntax', `"${k}" must be true or false`, e.id);
        if (e.sensitive !== undefined && typeof e.sensitive !== 'boolean') report('error', 'syntax', '"sensitive" must be true or false', e.id);
        if (e.description !== undefined && typeof e.description !== 'string') report('error', 'syntax', 'description is not text', e.id);
      });
      const members = new Set();
      for (const c of d.type.object?.composition ?? []) guard(() => {
        if (c.kind !== 'oneOf') return report('info', 'syntax', `composition "${c.kind}" is not supported`, d.id);
        const bad = text => { throw Object.assign(new Error(text), { rule: 'syntax', id: d.id }); };
        if (typeof c.required !== 'boolean') bad('oneOf: "required" must be true or false');
        if (!Array.isArray(c.options) || c.options.length < 2 || c.options.some(o => !Array.isArray(o) || !o.length)) bad('oneOf needs at least two options, each with at least one element');
        for (const id of c.options.flat()) {
          if (!d.type.object.elements.some(e => e.id === id)) throw Object.assign(new Error(`oneOf: ${id} is not an element of this object`), { rule: 'reference', id: d.id });
          if (members.has(id)) bad(`oneOf: ${id} is in more than one option`);
          members.add(id);
        }
        usable.add(c);
      });
    }
    // Defaults come last, because the type may refer to a later definition.
    for (const e of doc.definitions.flatMap(d => d.type.object?.elements ?? [])) if (e.default !== undefined) {
      let t = e.type, limits = [];
      while (t?.ref && defs.has(t.ref.definition)) { const d = defs.get(t.ref.definition); limits.push(...d.constraints ?? []); t = d.type; }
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

  bmdl.mappings.forEach((m, i) => { unique(m.id, { key: `mapping ${i}`, id: `mapping ${i}` }); mappings.set(m.id, m); });

  (function identify(ops) {
    for (const op of ops) {
      if (!op.id) report('error', 'syntax', `operation {${Object.keys(op)}} has no "id"`);
      else unique(op.id, { key: 'operation', id: 'operation' });
      if (op.description !== undefined && typeof op.description !== 'string') report('error', 'syntax', 'description is not text', op.id);
      [op.forEach?.operations, op.then, ...(op.elseIf ?? []).map(b => b.then), op.else].forEach(list => identify(list ?? []));
    }
  })(bmdl.mappings.flatMap(m => m.operations ?? []));

  // The schema versions the mapping being checked is designed for.
  let view = { versions: new Map(), defs: new Map() };
  function schemas(m, dir = root) {
    const versions = new Map(), defs = new Map();
    for (const s of m.schemas) {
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
    }
    return { versions, defs };
  }

  // ---- types; null means the type cannot be known ----
  const def = id => view.defs.get(id) ?? stop('reference', `definition ${id} does not exist`);
  const resolve = t => { while (t?.ref) t = def(t.ref.definition).type; return t; };
  const named = r => !view.versions.has(r.document) ? stop('reference', `${r.document} is not listed in schemas`)
    : def(r.definition).doc === r.document ? { ref: { definition: r.definition } }
    : stop('reference', `${r.definition} is not in ${r.document}`);
  // An element of a oneOf can always be absent. Its own "required" counts only when its option is used: "needed".
  const derived = new Map();
  const choices = t => (resolve(t)?.object?.composition ?? []).filter(c => usable.has(c));
  const elements = t => {
    const o = resolve(t)?.object;
    if (!o?.composition) return o?.elements ?? [];
    if (!derived.has(o)) derived.set(o, o.elements.map(e => {
      const c = choices(t).find(c => c.options.flat().includes(e.id));
      return c ? { ...e, required: false, needed: e.required, choice: c } : e;
    }));
    return derived.get(o);
  };
  // Inside an unknown type nothing can be checked, so one mistake is not reported again by everything after it.
  const steps = (type, path = []) => path.map(id => {
    if (type === null) return { type, required: true, nullable: false };
    const e = elements(type).find(x => x.id === id) ?? stop('reference', `${id} cannot be reached here`);
    type = e.type;
    return e;
  });
  const at = (type, path) => path?.length ? steps(type, path).at(-1).type : type;
  const itemType = (t, what) => {
    const r = resolve(t);
    if (r && !r.array && r.builtin !== 'any') warn('notAList', `${what} is not a list`);
    return r?.array?.items ?? null;
  };
  const kind = t => { const r = resolve(t); return !r || r.builtin === 'any' ? null : r.builtin ?? (r.array ? 'list' : 'object'); };
  const fits = (from, to, where) => {
    const [a, b] = [kind(from), kind(to)];
    if (!a || !b) return report('info', 'compatibility', `${where}: not checked, type unknown`);
    if (a === 'list' && b === 'list') return fits(resolve(from).array.items, resolve(to).array.items, where);
    const differs = a === 'object' && from.ref?.definition !== to.ref?.definition;
    if (differs || (a !== b && !(a === 'integer' && b === 'decimal'))) warn('typeMismatch', `${where}: ${a} does not fit ${b}`);
  };
  const STR = { builtin: 'string' };
  const literalType = v => v === null || typeof v === 'object' ? null
    : { builtin: typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'decimal') : typeof v };

  // Does a literal fit what the schema says about the field? Patterns are not checked: their rules differ per schema language.
  const dateOk = v => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
  const timeOk = v => /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)?$/.test(v);
  const temporal = { date: dateOk, time: timeOk, dateTime: v => v[10] === 'T' && dateOk(v.slice(0, 10)) && timeOk(v.slice(11)) };
  const limits = t => { const all = []; while (t?.ref) { const d = def(t.ref.definition); all.push(...d.constraints ?? []); t = d.type; } return all; };
  const problem = (v, t) => {
    const k = kind(t), limit = kind => limits(t).find(c => c.kind === kind)?.value;
    if (typeof v === 'string' && temporal[k] && !temporal[k](v)) return `is not a valid ${k}`;
    if (limit('enum') && !limit('enum').includes(v)) return `is not one of ${limit('enum').join(', ')}`;
    const length = [...String(v)].length;
    if (typeof v === 'string' && length < limit('minLength')) return `is shorter than ${limit('minLength')} characters`;
    if (typeof v === 'string' && length > limit('maxLength')) return `is longer than ${limit('maxLength')} characters`;
    if (typeof v === 'number' && v < limit('minimum')) return `is less than ${limit('minimum')}`;
    if (typeof v === 'number' && v > limit('maximum')) return `is more than ${limit('maximum')}`;
  };
  const literalFits = (v, to, where, nullable = true) => {
    if (v === null) return nullable ? undefined : warn('literalValue', `${where}: null is not allowed`);
    const k = kind(to), type = literalType(v);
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
  const assume = (scope, keys) => ({ ...scope, [PRESENT]: new Set([...(scope[PRESENT] ?? []), ...keys]) });
  const operand = (o, scope) => {
    if (o && 'literal' in o) return literalType(o.literal);
    need(o, ['from'], 'value');
    return at(scopeType(o, scope), o.path);
  };
  const define = (scope, name, type) => name.includes('.') ? stop('syntax', `the name "${name}" contains a dot`) : Object.hasOwn(scope, name) ? stop('syntax', `the name "${name}" is already used here`) : { ...scope, [name]: type };
  const compare = new Set(['equals', 'notEquals', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual']);
  function condition(c, scope) {
    if (typeof c?.instruction === 'string') return void Object.values(c.inputs ?? {}).flat().forEach(o => operand(o, scope));
    const [[name, args] = [], ...more] = Object.entries(c ?? {});
    if (more.length) stop('syntax', `a condition has more than one test: ${Object.keys(c)}`);
    if (name === 'and' || name === 'or') {
      if (!(args?.length > 1)) stop('syntax', `"${name}" needs at least two conditions`);
      return args.forEach(x => condition(x, scope));
    }
    if (name === 'exists' || name === 'notExists') return void operand(args, scope);
    if (!compare.has(name) || args?.length !== 2) stop('syntax', `invalid condition ${JSON.stringify(c)}`);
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
  function result(f, scope, where) {
    const inputs = Object.fromEntries(Object.entries(f.inputs ?? {}).map(([k, o]) => [k, [o].flat().map(x => operand(x, scope))]));
    if ('instruction' in f || 'expression' in f) return null;
    need(f, ['function'], 'transform');
    const expect = (k, t) => { need(inputs, [k], f.function); inputs[k].forEach(x => fits(x, t, `${where} (${f.function})`)); return inputs[k][0]; };
    switch (f.function) {
      case 'concat': expect('values', STR); return STR;
      case 'split': expect('value', STR); return { array: { items: STR } };
      case 'itemAt': need(inputs, ['items'], 'itemAt'); return itemType(inputs.items[0], 'itemAt input');
      case 'default': {
        need(inputs, ['value', 'fallback'], 'default');
        const unknown = [f.when ?? []].flat().find(w => !['missing', 'null', 'emptyString', 'emptyList'].includes(w));
        if (unknown !== undefined) stop('syntax', `default has unknown case "${unknown}"`);
        if (!f.when?.length) report('info', 'syntax', `${where}: fallback cases not specified`);
        const fallback = [f.inputs.fallback].flat()[0];
        if ('literal' in fallback) literalFits(fallback.literal, inputs.value[0], `${where} (default)`); else fits(inputs.fallback[0], inputs.value[0], `${where} (default)`);
        return inputs.value[0];
      }
      case 'multiply': expect('values', { builtin: 'decimal' }); return inputs.values.some(x => !kind(x)) ? null : { builtin: inputs.values.every(x => kind(x) === 'integer') ? 'integer' : 'decimal' };
      case 'toString': need(inputs, ['value'], 'toString'); return STR;
      case 'lookup': expect('value', STR); return STR;
      case 'formatDate': need(inputs, ['value'], 'formatDate'); if (!['dateTime', 'time'].includes(kind(inputs.value[0]))) expect('value', { builtin: 'date' }); return STR;
      case 'generate': {
        need(f, ['what'], 'generate');
        if (f.inputs) stop('syntax', 'generate has no "inputs"');
        const builtin = { uuid: 'string', currentDateTime: 'dateTime', currentDate: 'date', randomNumber: 'integer' }[f.what];
        if (!builtin) report('info', 'syntax', `${where}: custom generated value "${f.what}"`);
        return builtin ? { builtin } : null;
      }
      case 'toInteger': expect('value', STR); return { builtin: 'integer' };
      case 'find': case 'filter': {
        need(f, ['as', 'where'], f.function); need(inputs, ['items'], f.function);
        const item = itemType(inputs.items[0], `${f.function} input`);
        condition(f.where, define(scope, f.as, item));
        return f.function === 'find' ? item : inputs.items[0];
      }
      case 'flatten': {
        need(f, ['each'], 'flatten');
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
        need(f, ['as', 'by'], 'group'); need(inputs, ['items'], 'group');
        if (!f.by.length) stop('syntax', 'group has an empty "by"');
        const item = itemType(inputs.items[0], 'group input'), inner = define(scope, f.as, item), row = {};
        for (const b of f.by) {
          need(b, ['name', 'value'], 'group "by"');
          if (b.name === 'items' || Object.hasOwn(row, b.name)) stop('syntax', `group cannot use the name "${b.name}" ${b.name === 'items' ? 'for a key' : 'twice'}`);
          row[b.name] = operand(b.value, inner);
        }
        return { array: { items: { row: { ...row, items: { array: { items: item } } } } } };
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

  // ---- operations; returns { all, sure }: targets possibly filled, and filled in every branch ----
  const show = p => p.join('/') || '(whole target)';
  const covers = (list, p) => list.some(q => q.every((x, i) => x === p[i]));
  const full = (type, prefix, sure) => elements(type).every(e => {
    const p = [...prefix, e.id];
    return !e.required || covers(sure, p) || (resolve(e.type)?.object && full(e.type, p, sure));
  }) && choices(type).every(c => !c.required || c.options.some(o => used(type, prefix, o, sure)));
  // Is this option of a oneOf completely filled? "maybe": targets copied from a source that can be absent.
  const used = (type, prefix, option, sure, maybe = []) => {
    const done = e => {
      const p = [...prefix, e.id];
      return (covers(sure, p) && !covers(maybe, p)) || (resolve(e.type)?.object && sure.some(q => q.length > p.length && covers([p], q)) && full(e.type, p, sure));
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
    const half = new Map(), gates = [], parts = [];
    const apart = (p, q) => tagged.some(a => show(a.path) === show(p) && tagged.some(b => show(b.path) === show(q) && a.key === b.key && a.option !== b.option));
    const add = r => {
      described.push(...r.described ?? []); loops.push(...r.loops ?? []);
      maybe.push(...r.maybe ?? []); tagged.push(...r.tagged ?? []);
      for (const p of r.all) for (const q of all) if (!apart(p, q)) pairs.add(pair(p, q));
      r.pairs?.forEach(x => pairs.add(x)); r.met?.forEach((v, x) => met.set(x, v));
      gates.push(...r.gates ?? []); parts.push({ all: r.all, half: r.half });
      for (const p of r.all) if (all.some(q => overlaps(p, q))) report('error', 'conflict', `${show(p)} is filled more than once`);
      all.push(...r.all); sure.push(...r.sure); units.push(...r.units ?? []); partial.push(...r.partial ?? []);
    };
    // An object or a list whose content nobody can check, because the value is described in words or its type is unknown.
    const verify = (from, to, p) => {
      if (kind(from) || !['object', 'list'].includes(kind(to))) return fits(from, to, show(p));
      described.push(p);
      report('info', 'completeness', `${show(p)}: described, not verifiable`);
    };
    const write = (p, from) => add({ all: [p], sure: [p], gates: [{ path: p, on: from?.gates ?? [] }], maybe: from?.maybe ? [p] : [], tagged: (from?.tags ?? []).map(t => ({ ...t, path: p })) });
    for (const op of ops) guard(() => {
      const outer = current;
      const copy = Boolean(op.map?.fields);
      current = { id: op.id, accepted: (op.accepted ?? []).filter(a => copy === Array.isArray(a.target)), used: new Set() };
      try {
        for (const a of op.accepted ?? []) {
          if (copy !== Array.isArray(a.target)) report('error', 'syntax', copy ? `accepted "${a.check}" on a field copy has no "target"` : `accepted "${a.check}" has a "target", which only a field copy needs`);
          if (!codes.includes(a.check)) stop('syntax', `accepted has unknown check "${a.check}"`);
          if (!a.reason?.trim()) stop('syntax', `accepted "${a.check}" has no "reason"`);
        }
        one(op);
        current.accepted.filter(a => !current.used.has(a)).forEach(a => report('info', 'compatibility', `accepted "${a.check}"${a.target ? ` for ${show(a.target)}` : ''} no longer applies: ${a.reason}`));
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
          const r = operations(b.then, assume(rest, checked(b.if)), target, stack);
          rest = assume(rest, failed(b.if));
          return r;
        });
        rs.push(operations(op.else ?? [], rest, target, stack));
        // An optional object filled inside a branch must be complete in that branch.
        const units = [], partial = [];
        for (const r of rs) for (const p of new Map(r.all.flatMap(p => p.slice(0, -1).map((_, i) => p.slice(0, i + 1))).map(p => [show(p), p])).values()) {
          const e = steps(target, p).at(-1);
          if (!e.required) (full(e.type, p, r.sure) ? units : partial).push(p);
        }
        const paths = [...new Map(rs.flatMap(r => r.all).map(p => [show(p), p])).values()];
        return add({ all: paths, sure: paths.filter(p => rs.every(r => covers(r.sure, p))), units: [...units, ...rs.flatMap(r => r.units)], partial: [...partial, ...rs.flatMap(r => r.partial)],
          described: rs.flatMap(r => r.described), loops: rs.flatMap(r => r.loops), maybe: rs.flatMap(r => r.maybe), pairs: rs.flatMap(r => [...r.pairs]), gates: rs.flatMap(r => r.gates), half: new Map(rs.flatMap(r => [...r.half])),
          // A branch that fills the whole object meets the rules inside it.
          met: new Map(rs.flatMap(r => [...r.met]).filter(([x, prefix]) => rs.every(r => r.met.has(x) || covers(r.sure, prefix)))) });
      }
      // "map" and "use" without a target fill the whole item.
      if (k !== 'map' && k !== 'use') need(o, ['target'], k);
      if (o.target?.length === 0) stop('syntax', `${k} has an empty target`);
      const path = o.target ?? [], to = at(target, path), where = show(path);
      if (k === 'map') {
        need(o, ['source'], 'map');
        const from = operand(o.source, scope);
        // One assignment: does the source fit, and may it be absent where the target is required?
        const assign = (source, sourcePath, targetPath) => {
          const p = [...path, ...targetPath], sources = steps(source, sourcePath ?? []), targets = steps(target, p);
          verify(sources.length ? sources.at(-1).type : source, targets.length ? targets.at(-1).type : target, p);
          const base = o.source.from ? scopeType(o.source, scope) : null, whole = [...(o.source.path ?? []), ...(o.fields ? sourcePath : [])];
          if (base?.unanswered && targets.at(-1)?.required) warnNoMatch(o.source.from, show(p));
          const absent = base?.absent && !known(scope, o.source.from);
          const stepKey = (i, id) => key({ from: o.source.from, path: [...whole.slice(0, i), id] });
          const missing = steps(base, whole).map((e, i) => (!e.required || e.nullable) && !known(scope, stepKey(i, e.id)));
          const optional = missing.some(Boolean);
          // Elements of one oneOf option are present together, unless they are optional within it.
          const gates = steps(base, whole).flatMap((e, i) => {
            if (!missing[i]) return [];
            const own = !e.choice || !e.needed || e.nullable ? [stepKey(i, e.id)] : [];
            const mates = e.choice?.options.find(x => x.includes(e.id));
            return !mates || mates.some(id => known(scope, stepKey(i, id))) ? own : [...own, `one of ${stepKey(i, mates[0])}`];
          });
          if (absent) gates.push(o.source.from);
          if ((absent || optional) && targets.at(-1)?.required) warn('optionalToRequired', `${show(p)}: optional source, required target${unusedDefault(steps(base, whole).at(-1))}`);
          const tags = steps(base, whole).flatMap((e, i) => e.choice ? [{ key: key({ from: o.source.from, path: [...whole.slice(0, i), e.choice.options.flat()[0]] }), choice: e.choice, option: e.choice.options.findIndex(x => x.includes(e.id)), always: e.needed && !e.nullable && !missing.slice(i + 1).some(Boolean) }] : []);
          return { maybe: absent || optional, tags, gates };
        };
        if (!o.fields) {
          if (o.exclude) stop('syntax', 'map has "exclude" but no "fields"');
          const info = o.source.from ? assign(scopeType(o.source, scope), o.source.path, []) : void literalFits(o.source.literal, to, where, steps(target, path).at(-1)?.nullable);
          return write(path, info);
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
        if ('literal' in o && (o.literal === null || typeof o.literal !== 'object')) literalFits(o.literal, to, where, nullable);
        else verify('literal' in o ? null : result(o, scope, where), to, path);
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
        complete(o, define(scope, o.as, itemType(operand(o.source, scope), 'forEach source')), itemType(to, where), stack);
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
        m.inputs.forEach(i => fits(operand(o.inputs[i.name], scope), named(i.type), `${m.id} input ${i.name}`));
        fits(named(m.output), to, where);
        mapping(m, stack);
      }
      write(path);
    }
    // Which required oneOf rules are met here? Remembered per branch, so an "if" may fill another option in each branch.
    for (const prefix of new Map([[], ...all.flatMap(p => p.map((_, i) => p.slice(0, i)))].map(p => [show(p), p])).values()) {
      const type = at(target, prefix);
      choices(type).forEach((c, i) => {
        if (c.options.some(o => used(type, prefix, o, sure, maybe)) || carried(type, prefix, c, { sure, maybe, tagged })) met.set(`${show(prefix)} ${i}`, prefix);
        // When an option is used, is each element it needs filled too?
        for (const option of c.options) {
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
    return { all, sure, units, partial, described, loops, maybe, pairs, met, gates, half };
  }

  // ---- completeness, including "notMapped" ----
  const progress = new Map(), zero = () => ({ mapped: 0, some: 0, described: 0, missing: 0, skipped: 0 });
  let tally = zero(); // target fields of the mapping being checked
  function complete(owner, scope, target, stack) {
    scope = letValues(owner.let, scope);
    const { all, sure, units, partial, described, loops, pairs, met, half } = operations(owner.operations, scope, target, stack);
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
    const walk = (type, prefix) => {
      choices(type).forEach((c, i) => alternatives(type, prefix, c, i));
      elements(type).forEach(e => field(e, prefix, e.choice && met.has(`${show(prefix)} ${choices(type).indexOf(e.choice)}`)));
    };
    const alternatives = (type, prefix, c, i) => {
      const text = c.options.map(o => [...prefix, o.join(' + ')].join('/')).join(' or ');
      const inside = c.options.map(o => all.filter(p => o.some(id => overlaps([...prefix, id], p) && p.length > prefix.length)));
      const both = inside.some((a, n) => inside.slice(n + 1).some(b => a.some(p => b.some(q => pairs.has(pair(p, q))))));
      if (both) report('warning', 'completeness', `only one is allowed, but more than one can be filled: ${text}`);
      const unmet = c.required && !met.has(`${show(prefix)} ${i}`);
      // The two warnings around this one already say it for a required oneOf, or for one that can be used twice.
      if (!both && !unmet) for (const [name, { path: p, option }] of half) {
        if (name !== `${show(p)} ${i}` || show(p.slice(0, -1)) !== show(prefix) || covers(skipped, p)) continue;
        if (!all.some(q => covers([p], q))) tally.missing++;
        const by = option.filter(q => show(q) !== show(p) && all.some(x => covers([q], x))).map(show).join(' or ');
        report('warning', 'completeness', `${show(p)} is required when ${by} is used, but ${all.some(q => covers([p], q)) ? 'it can stay empty' : 'not mapped'}`);
      }
      if (unmet && !c.options.every(o => o.some(id => covers(skipped, [...prefix, id])))) {
        if (!inside.some(a => a.length)) tally.missing++;
        report('warning', 'completeness', `one is required but ${inside.some(a => a.length) ? 'filled only in some cases' : 'not mapped'}: ${text}`);
      }
    };
    // "chosen": this element belongs to a oneOf that is filled in every case, possibly with another option.
    const field = (e, prefix, chosen) => {
      const p = [...prefix, e.id];
      const inside = all.some(q => q.length > p.length && overlaps(p, q)), object = resolve(e.type)?.object;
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
      if (object && (inside || (e.required && !covers(all, p)))) walk(e.type, p);
      else if (e.required) {
        if (!covers(all, p)) tally.missing++;
        report('warning', 'completeness', `${show(p)} is required but ${covers(all, p) ? 'filled only in some cases' : 'not mapped'}`);
      } else if (!covers(all, p)) {
        open.push(p);
        // The oneOf warning already covers a required one; without it, another option may be in use.
        if (!e.choice || (!e.choice.required && !e.choice.options.flat().some(id => all.some(q => overlaps([...prefix, id], q))))) {
          report('info', 'completeness', `${show(p)} is optional and not mapped${e.default === undefined ? '' : `; the schema declares the default ${JSON.stringify(e.default)}`}`);
        }
      }
    };
    // Something that fills the whole target, such as a "use" without a target, counts once.
    if (!covers(all, []) || all.length > 1) walk(target, []);
    else if (!covers(loops, [])) {
      const always = covers(sure, []);
      tally[covers(described, []) ? 'described' : always ? 'mapped' : 'some']++;
      if (!always && resolve(target)?.object) report('warning', 'completeness', `${show([])} is filled only in some cases`);
    }
    return open;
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
    const outer = [view, current, tally];
    try {
      current = { id: m.id, accepted: [], used: new Set() };
      view = schemas(m, home.get(m).dir);
      tally = zero();
      const open = complete(m, Object.fromEntries(m.inputs.map(i => [i.name, named(i.type)])), named(m.output), [...stack, m.id]);
      if (!stack.length) { unfilled.set(m.id, open); progress.set(m.id, tally); }
    } finally { [view, current, tally] = outer; }
  }
  bmdl.mappings.forEach(m => guard(() => mapping(m)));

  // What keeps a structure from being passed on as it is. The two schemas have different IDs, so fields are compared by name.
  const alike = (t, c) => c.options.map(o => o.map(id => elements(t).find(e => e.id === id).name).sort().join(' + ')).sort().join(', ');
  function differences(from, to, where = [], seen = new Set()) {
    const pair = `${from.ref?.definition} ${to.ref?.definition}`;
    if (from.ref && to.ref) { if (seen.has(pair)) return []; seen = new Set([...seen, pair]); }
    const [a, b] = [kind(from), kind(to)], here = where.join('/') || 'the whole part';
    if (!a || !b) return [];
    if (a !== b && !(a === 'integer' && b === 'decimal')) return [`${here} is ${a} in the source and ${b} in the target`];
    if (a === 'list') return differences(resolve(from).array.items, resolve(to).array.items, where, seen);
    if (a !== 'object') return [];
    const [x, y] = [elements(from), elements(to)], p = e => [...where, e.name].join('/');
    return [
      ...x.filter(e => !y.some(t => t.name === e.name)).map(e => `${p(e)} is not in the target`),
      ...y.flatMap(t => {
        const e = x.find(e => e.name === t.name);
        if (!e) return [`${p(t)} is not in the source`];
        return [
          ...!e.required && t.required ? [`${p(t)} is optional in the source and required in the target${unusedDefault(e)}`] : [],
          ...e.nullable && !t.nullable ? [`${p(t)} can be null in the source but not in the target`] : [],
          ...differences(e.type, t.type, [...where, t.name], seen),
        ];
      }),
      ...choices(to).filter(c => !choices(from).some(d => alike(from, d) === alike(to, c) && (d.required || !c.required)))
        .map(c => `the rule "one of ${alike(to, c)}" in ${here} is not in the source`),
    ];
  }

  // ---- the integration: systems with their interfaces, and the calls between them ----
  function integrate(doc) {
    need(doc, ['id', 'version', 'schemas', 'systems', 'flow'], 'integration');
    const own = id => unique(id, { key: 'integration', id: 'integration' });
    view = schemas(doc);
    const systems = new Set(), interfaces = new Map();
    for (const s of doc.systems) {
      need(s, ['id', 'name'], 'system'); own(s.id); systems.add(s.id);
      for (const i of s.interfaces ?? []) guard(() => {
        need(i, ['id', 'name', 'messages'], 'interface'); own(i.id);
        const parts = new Map();
        interfaces.set(i.id, parts);
        // The status says which response or error came back, so it belongs to the interface and not to one message.
        if (i.status) guard(() => {
          need(i.status, ['id', 'schema'], `status of ${i.id}`); own(i.status.id);
          if (!i.messages.some(m => m.kind !== 'request')) report('error', 'syntax', 'has a status but no response or error', i.id);
          parts.set(i.status.id, { message: 'status', type: null });
          parts.get(i.status.id).type = named(i.status.schema);
        });
        if (i.messages.filter(m => m.kind === 'request').length > 1) report('error', 'syntax', 'has more than one request', i.id);
        for (const m of i.messages) guard(() => {
          if (!['request', 'response', 'error'].includes(m.kind)) stop('syntax', `${i.id} has unknown message kind "${m.kind}"`);
          for (const p of m.parts ?? []) guard(() => {
            need(p, ['id', 'kind', 'schema'], `part of ${i.id}`); own(p.id);
            if (!['payload', 'headers', 'pathParameters', 'queryParameters'].includes(p.kind)) report('info', 'syntax', `part kind "${p.kind}" is not supported`, p.id);
            parts.set(p.id, { message: m.kind, type: null });
            parts.get(p.id).type = named(p.schema);
          });
        });
      });
    }
    need(doc.flow, ['startedBy', 'calls'], 'flow');
    if (!systems.has(doc.flow.startedBy)) report('error', 'reference', `system ${doc.flow.startedBy} does not exist`, doc.id);
    // All call IDs, so that a source can be told apart from one that exists but is not available yet.
    const calls = new Map();
    (function collect(list) {
      for (const c of list) guard(() => { need(c, ['id', 'interface'], 'call'); own(c.id); calls.set(c.id, c); collect(c.calls ?? []); });
    })(doc.flow.calls);
    const at = (c, kinds) => [...interfaces.get(c.interface) ?? []].filter(([, p]) => kinds.includes(p.message)).map(([id]) => `${c.id}/${id}`);
    const all = ['request', 'response', 'error', 'status'];

    const counts = { mapped: 0, unchanged: 0, undecided: 0, missing: 0, skipped: 0 };
    const needs = new Map(); // call -> calls next to it whose results its request uses
    function visit(c, parent, siblings) {
      const parts = interfaces.get(c.interface);
      if (!parts) return report('error', 'reference', `interface ${c.interface} does not exist`, c.id);
      // The caller fills the request from what it received and from its other calls. The called system fills the
      // response from its request and from the calls it makes itself. The list says nothing about the order of calls.
      const before = [...parent ? at(parent, ['request']) : [], ...siblings.filter(e => e !== c).flatMap(e => at(e, all))];
      const inside = [...at(c, ['request']), ...(c.calls ?? []).flatMap(e => at(e, all))];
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
      current = { id: c.id, accepted: [], used: new Set() };
      needs.set(c.id, new Set());
      for (const f of c.fills ?? []) guard(() => {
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
        need(n, ['part'], 'notMapped');
        if (!n.reason?.trim()) stop('syntax', 'notMapped has no "reason"');
        claim(n.part);
        counts.skipped++;
      });
      // The system that starts the flow makes the first request itself, and a system that calls nothing makes its own
      // response, so nothing has to be mapped into them.
      for (const [id, p] of parts) {
        if (done.has(id) || (p.message === 'request' ? !parent : !c.calls?.length)) continue;
        const optional = p.type && resolve(p.type).object && elements(p.type).every(e => !e.required) && !choices(p.type).some(c => c.required);
        if (!optional) counts.missing++;
        report(optional ? 'info' : 'warning', 'completeness', `${id} has no mapping`);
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
  return Object.defineProperty(findings, 'progress', { value: progress });
}

const findings = check(load(process.argv.slice(2).find(a => a !== '--test')));
findings.forEach(f => console.log(`${f.severity}: [${f.rule}] ${f.message}`));
const words = { mapped: 'mapped', unchanged: 'passed on unchanged', some: 'in some cases', described: 'not verifiable', undecided: 'with an open origin', missing: 'required and not mapped', skipped: 'left out on purpose' };
findings.progress.forEach((t, id) => console.log(`progress: ${id}: ${Object.entries(words).filter(([k]) => t[k] || k === 'mapped').map(([k, w]) => `${t[k]} ${w}`).join(', ')}`));
const count = s => findings.filter(f => f.severity === s).length;
console.log(`${count('error') ? 'INCOMPLETE' : 'OK'}: ${count('error')} errors, ${count('warning')} warnings, ${count('accepted')} accepted, ${count('info')} info`);
if (count('error')) process.exitCode = 1;

if (process.argv.includes('--test')) {
  let folder = '.';
  const run = edit => { const d = load(folder); edit(d, d.bmdl?.mappings[1], d.bmdl?.mappings[0]); return check(d); };
  const every = d => { d.integration?.schemas.forEach(s => d.open(s.path)); return [...new Set([...d.udm, ...d.files.values()])].filter(u => u?.definitions); };
  const elem = (d, id) => every(d).flatMap(u => u.definitions).flatMap(x => x.type.object?.elements ?? []).find(e => e.id === id);
  const expect = (severity, rule, pattern, edit) => {
    const got = run(edit);
    assert(got.some(f => f.severity === severity && f.rule === rule && pattern.test(f.message)), `${pattern}: ${JSON.stringify(got)}`);
    if (severity !== 'error') assert(!got.some(f => f.severity === 'error'), `${pattern}: unexpected ${JSON.stringify(got)}`);
    console.log(`ok  ${severity} ${rule}: ${pattern.source}`);
  };
  const clean = (what, edit) => { assert.deepEqual(run(edit), []); console.log(`ok  nothing reported: ${what}`); };
  const weight = { from: 'item', path: ['el_s_weight'] }, currency = ['el_t_currency'];
  const when = (v, literal) => ({ if: { equals: [weight, { literal: v }] }, then: [{ transform: { literal, target: currency } }] });
  const customer = m => m.operations[2].forEach.operations;

  clean('the draft itself', () => {});
  clean('renamed source field', d => { elem(d, 'el_s_first_name').name = 'givenName'; });
  clean('comparison with an empty string', (d, i, m) => { customer(m)[6].forEach.operations[4].if.notEquals[1].literal = ''; });
  // A new eShop version without paymentDue.
  const publish = d => {
    const next = structuredClone(d.udm[0]); next.version = '0.1.1';
    const order = next.definitions.find(x => x.id === 'def_s_order').type.object;
    order.elements = order.elements.filter(e => e.id !== 'el_s_payment_due');
    d.udm.push(next);
  };
  const move = m => { m.schemas[0].version = '0.1.1'; };
  clean('new schema version published, mapping not moved', publish);
  expect('error', 'reference', /payment_due cannot be reached/, (d, i, m) => { publish(d); move(m); move(i); });
  expect('error', 'reference', /map_package_item uses udm_eshop_batch 0.1, but its caller uses 0.1.1/, (d, i, m) => { publish(d); move(m); });
  expect('error', 'reference', /udm_eshop_batch version 0.2 does not exist/, (d, i) => { i.schemas[0].version = '0.2'; });
  expect('error', 'reference', /udm_eshop_batch is not listed in schemas/, (d, i) => { i.schemas.shift(); });
  expect('error', 'syntax', /lists udm_eshop_batch more than once/, (d, i) => { i.schemas.push(i.schemas[0]); });
  expect('error', 'syntax', /has no "schemas"/, (d, i) => { delete i.schemas; });
  expect('error', 'syntax', /has no "version"/, d => { delete d.udm[0].version; });
  expect('error', 'syntax', /^el_t_currency: "required" must be true or false/, d => { delete elem(d, 'el_t_currency').required; });
  expect('error', 'syntax', /^el_s_tier: "nullable" must be true or false/, d => { elem(d, 'el_s_tier').nullable = 'yes'; });
  clean('description and sensitive on a field', d => { Object.assign(elem(d, 'el_s_tier'), { description: 'Set by the loyalty programme', sensitive: false }); });
  expect('error', 'syntax', /^el_s_tier: "sensitive" must be true or false/, d => { elem(d, 'el_s_tier').sensitive = 'YES'; });
  expect('error', 'syntax', /^el_s_tier: description is not text/, d => { elem(d, 'el_s_tier').description = 5; });
  expect('error', 'syntax', /two documents with version 0.1/, d => { d.udm.push(d.udm[0]); });
  const names = (name, more) => ({ name, function: 'toInteger', inputs: { value: { from: 'item', path: ['el_s_quantity'] } }, ...more });
  clean('let on a mapping, used by an operation', (d, i) => {
    i.let = [names('amount')];
    i.operations[1] = { id: 'op_quantity', map: { source: { from: 'amount' }, target: ['el_t_quantity'] } };
  });
  expect('error', 'reference', /"dims" is not defined here/, (d, i, m) => { customer(m)[0].map.source = { from: 'dims' }; });
  expect('error', 'syntax', /let "amount" cannot have a target/, (d, i) => { i.let = [names('amount', { target: ['el_t_quantity'] })]; });
  expect('error', 'syntax', /the name "item" is already used here/, (d, i) => { i.let = [names('item')]; });
  expect('error', 'syntax', /transform has no "target"/, (d, i) => { delete i.operations[2].transform.target; });
  expect('error', 'syntax', /map has an empty target/, (d, i) => { i.operations[0].map.target = []; });
  expect('error', 'conflict', /whole target\) is filled more than once/, (d, i, m) => {
    const items = customer(m)[6].forEach.operations[5].forEach.operations[2].forEach.operations[4].forEach.operations;
    items.push(items[0]);
  });
  const tier = m => customer(m)[2].transform;
  expect('info', 'syntax', /tier: fallback cases not specified/, (d, i, m) => { delete tier(m).when; });
  expect('error', 'syntax', /default has unknown case "zero"/, (d, i, m) => { tier(m).when.push('zero'); });
  expect('warning', 'compatibility', /tier \(default\): integer does not fit string/, (d, i, m) => { tier(m).inputs.fallback.literal = 5; });
  clean('description on an operation', (d, i) => { i.operations[2].description = 'Fulfilment works in euros only'; });
  expect('error', 'syntax', /operation {transform} has no "id"/, (d, i) => { delete i.operations[3].then[0].id; });
  expect('error', 'syntax', /duplicate id op_run_id/, (d, i) => { i.operations[2].id = 'op_run_id'; });
  expect('error', 'syntax', /op_currency: description is not text/, (d, i) => { i.operations[2].description = 5; });
  expect('error', 'reference', /^op_quantity: el_gone cannot be reached/, (d, i) => { i.operations[1].transform.inputs.value.path = ['el_gone']; });
  clean('renamed field inside a copy', d => { elem(d, 'el_s_sku').name = 'articleNumber'; });
  expect('info', 'completeness', /op_copy_item: el_s_color is not in this copy/, d => {
    const x = d.udm[0].definitions.find(x => x.id === 'def_s_item').type.object.elements;
    x.push({ ...x[0], id: 'el_s_color', name: 'color' });
  });
  expect('warning', 'completeness', /el_t_sku is required but not mapped/, (d, i) => { i.operations[0].map.exclude.push(i.operations[0].map.fields.shift().source[0]); });
  expect('warning', 'compatibility', /op_copy_item: el_t_sku: optional source/, d => { elem(d, 'el_s_sku').required = false; });
  expect('warning', 'compatibility', /op_copy_item: el_t_weight: string does not fit decimal/, (d, i) => { i.operations[0].map.fields[2].source = ['el_s_title']; i.operations[0].map.exclude.push('el_s_weight'); });
  expect('error', 'conflict', /el_s_sku is both copied and excluded/, (d, i) => { i.operations[0].map.exclude.push('el_s_sku'); });
  expect('error', 'conflict', /el_t_quantity is filled more than once/, (d, i) => { i.operations[0].map.fields.push({ source: ['el_s_quantity'], target: ['el_t_quantity'] }); });
  expect('error', 'syntax', /field pair has no "target"/, (d, i) => { delete i.operations[0].map.fields[0].target; });
  expect('error', 'syntax', /"exclude" but no "fields"/, (d, i) => { delete i.operations[0].map.fields; });
  expect('error', 'syntax', /if has no "then"/, (d, i) => { delete i.operations[3].then; });
  expect('error', 'syntax', /unknown operation/, (d, i) => { i.operations.push({ copyy: {} }); });
  expect('error', 'syntax', /duplicate id/, (d, i) => { i.id = 'map_batch_to_run'; });
  expect('info', 'syntax', /custom function/, (d, i) => { i.operations[1].transform.function = 'parseQuantity'; });
  expect('info', 'compatibility', /not checked/, (d, i) => { i.operations[1].transform = { instruction: 'Parse it', target: ['el_t_quantity'] }; });
  expect('error', 'reference', /el_gone cannot be reached/, (d, i) => { i.operations[1].transform.inputs.value.path = ['el_gone']; });
  expect('error', 'reference', /"order" is not defined here/, (d, i) => { i.operations[1].transform.inputs.value.from = 'order'; });
  expect('error', 'reference', /eventually uses itself/, (d, i) => { i.operations.push({ use: { mapping: i.id, inputs: { item: { from: 'item' } } } }); });
  expect('error', 'conflict', /currency is filled more than once/, (d, i) => { i.operations.push(i.operations[2]); });
  expect('error', 'conflict', /currency is filled more than once/, (d, i) => { i.operations.splice(2, 1, when(1, 'EUR'), when(2, 'USD')); });
  expect('warning', 'compatibility', /string does not fit integer/, (d, i) => { i.operations[1] = { id: 'op_quantity', map: { source: { from: 'item', path: ['el_s_quantity'] }, target: ['el_t_quantity'] } }; });
  expect('warning', 'compatibility', /comparison of decimal with string/, (d, i) => { i.operations[3].if.greaterThanOrEqual[1].literal = 'ten'; });
  expect('warning', 'compatibility', /optional source, required target/, d => { elem(d, 'el_s_carrier').required = false; });
  const carrier = m => customer(m)[6].forEach.operations[5].forEach.operations[1];
  const accept = (check, reason) => (d, i, m) => { elem(d, 'el_s_carrier').required = false; carrier(m).accepted = [{ check, reason }]; };
  expect('accepted', 'compatibility', /optional source.*: eShop always sends it/, accept('optionalToRequired', 'eShop always sends it'));
  assert.equal(run(accept('optionalToRequired', 'x')).length, 1); console.log('ok  an accepted warning is not also reported as a warning');
  expect('warning', 'compatibility', /optional source, required target/, accept('typeMismatch', 'wrong check'));
  expect('warning', 'compatibility', /optional source, required target/, (d, i, m) => { elem(d, 'el_s_carrier').required = false; customer(m)[6].accepted = [{ check: 'optionalToRequired', reason: 'on the enclosing forEach' }]; });
  expect('info', 'compatibility', /no longer applies/, (d, i, m) => { carrier(m).accepted = [{ check: 'optionalToRequired', reason: 'x' }]; });
  expect('error', 'syntax', /accepted "optionalToRequired" has no "reason"/, accept('optionalToRequired'));
  expect('error', 'syntax', /accepted has unknown check/, accept('typo', 'x'));
  expect('warning', 'completeness', /currency is required but not mapped/, (d, i) => { i.operations.splice(2, 1); });
  expect('warning', 'completeness', /handling_tag is required but filled only in some cases/, (d, i) => { delete i.operations[3].else; });
  expect('info', 'completeness', /business_email is optional and not mapped/, (d, i, m) => { customer(m).splice(4, 1); });
  clean('required field marked notMapped with a reason', (d, i) => { i.operations.splice(2, 1); i.notMapped = [{ target: currency, reason: 'Billing fills this in' }]; });
  expect('error', 'syntax', /notMapped has no "reason"/, (d, i) => { i.operations.splice(2, 1); i.notMapped = [{ target: currency }]; });
  expect('error', 'conflict', /filled but marked notMapped/, (d, i) => { i.notMapped = [{ target: currency, reason: 'x' }]; });

  expect('warning', 'compatibility', /op_order_status: the lookup "lookup" may find nothing/, (d, i, m) => { delete customer(m)[6].forEach.operations[1].transform.onNoMatch; });
  clean('lookup without onNoMatch into an optional target', (d, i, m) => { delete m.operations[2].forEach.let[0].onNoMatch; });

  // Several inputs. Here i is the invoice body mapping and m is the path parameter mapping.
  folder = 'order-to-invoice';
  const lines = i => i.operations[6].forEach;
  clean('order, customer and price list to invoice', () => {});
  const open = i => { delete lines(i).let[0].onNoMatch; };
  expect('warning', 'compatibility', /op_unit_price: the lookup "price" may find nothing, but el_inv_unit_price is required/, (d, i) => open(i));
  expect('warning', 'compatibility', /op_amount: the lookup "price" may find nothing/, (d, i) => open(i));
  expect('warning', 'compatibility', /op_billing_address: the lookup "billingAddress" may find nothing/, (d, i) => { delete i.let[0].onNoMatch; });
  expect('accepted', 'compatibility', /op_unit_price: .*: every SKU has a price/, (d, i) => { open(i); lines(i).operations[1].accepted = [{ check: 'noMatch', reason: 'every SKU has a price' }]; });
  clean('any answer in onNoMatch', (d, i) => { lines(i).let[0].onNoMatch = 'Ask the pricing team'; });
  clean('default covers a lookup without onNoMatch', (d, i) => {
    open(i);
    lines(i).let.push({ name: 'unitPrice', function: 'default', inputs: { value: { from: 'price', path: ['el_price_unit_price'] }, fallback: { literal: 0.5 } }, when: ['missing'] });
    lines(i).operations[1].map.source = { from: 'unitPrice' };
    lines(i).operations[2].transform.inputs.values[1] = { from: 'unitPrice' };
  });
  expect('error', 'reference', /"prices" is not defined here/, (d, i) => { lines(i).let[0].inputs.items.from = 'prices'; });
  expect('error', 'reference', /"customer" is not defined here/, (d, i) => { i.inputs.splice(1, 1); });
  expect('error', 'reference', /udm_crm_customer is not listed in schemas/, (d, i) => { i.schemas.splice(1, 1); });
  expect('error', 'conflict', /customer_name is filled more than once/, (d, i) => { i.operations.push({ id: 'op_again', map: { source: { from: 'order', path: ['el_order_customer_id'] }, target: ['el_inv_customer', 'el_inv_customer_name'] } }); });
  expect('error', 'reference', /el_path_customer_id cannot be reached/, (d, i, m) => { i.operations.push({ ...m.operations[0], id: 'op_path' }); });
  expect('warning', 'compatibility', /comparison of string with integer/, (d, i) => { lines(i).let[0].where.equals[1].path = ['el_line_number']; });
  expect('warning', 'compatibility', /op_amount: .*string does not fit decimal/, (d, i) => { lines(i).operations[2].transform.inputs.values[0].path = ['el_line_sku']; });
  expect('warning', 'completeness', /map_invoice_path: el_path_customer_id is required but not mapped/, (d, i, m) => { m.operations = []; });

  // XML example. Here m is the manifest mapping.
  folder = '../complex_example';
  const shape = run(() => {}).map(f => `${f.severity} ${f.message.split(':')[0]}`).sort();
  assert.deepEqual(shape, ['carrier_scac', 'declared_value', 'handling_flags', 'manifest_id', 'shipment_id'].map(x => `info op_${x}`));
  console.log('ok  complex example reports only the values described in words');
  const manifest = d => d.bmdl.mappings[0], [picks, shipments] = [0, 1].map(n => d => manifest(d).let[n]);
  const shipment = d => manifest(d).operations[4].forEach, pick = d => shipment(d).operations[6].forEach;
  expect('error', 'reference', /^def_o_tier: anonymous but used 2 times/, d => { elem(d, 'el_o_city').type = { ref: { definition: 'def_o_tier' } }; });
  expect('info', 'reference', /^def_o_tier: anonymous and not used/, d => { elem(d, 'el_o_tier').type = { builtin: 'string' }; });
  expect('error', 'reference', /"pick.customer" is not defined here/, d => { shipments(d).by[0].value.from = 'pick.customer'; });
  assert.equal(run(d => { shipments(d).by[0].value.from = 'pick.customer'; }).filter(f => f.severity !== 'info').length, 1);
  console.log('ok  one bad reference is reported once');
  expect('error', 'reference', /"shipment.warehouse" is not defined here/, d => { shipment(d).operations[1].map.source.from = 'shipment.warehouse'; });
  expect('error', 'reference', /"item" is not defined here/, d => { picks(d).each.splice(1, 1); });
  expect('error', 'syntax', /flatten has no "each"/, d => { delete picks(d).each; });
  expect('error', 'syntax', /group has an empty "by"/, d => { shipments(d).by = []; });
  expect('error', 'syntax', /group cannot use the name "items" for a key/, d => { shipments(d).by[1].name = 'items'; });
  expect('error', 'syntax', /group cannot use the name "order" twice/, d => { shipments(d).by[1].name = 'order'; });
  expect('error', 'syntax', /contains a dot/, d => { picks(d).name = 'all.picks'; });
  expect('warning', 'compatibility', /flatten "order" is not a list/, d => { picks(d).each[0].source.path = ['el_o_batch_id']; });
  expect('warning', 'compatibility', /op_item_code_kit: .*optional source, required target/, d => { pick(d).operations[0].if = { equals: [{ from: 'pick.item', path: ['el_o_is_hazmat'] }, { literal: true }] }; });
  expect('warning', 'completeness', /el_d_incoterms is required but not mapped/, d => { shipment(d).operations[5].then.splice(2, 1); });
  expect('warning', 'compatibility', /comparison of string with decimal/, d => { shipment(d).operations[5].if = { and: [shipment(d).operations[5].if, { equals: [{ from: 'shipment.warehouseId' }, { literal: 1.5 }] }] }; });

  // Conditions, on the pick line of the XML example.
  const kind = d => pick(d).operations[0], hazmat = { equals: [{ from: 'pick.item', path: ['el_o_is_hazmat'] }, { literal: true }] };
  const same = (what, edit) => { assert.deepEqual(run(edit), run(() => {})); console.log(`ok  nothing new reported: ${what}`); };
  const present = { exists: { from: 'pick.component' } }, absent = { notExists: { from: 'pick.component' } };
  same('"and" with "exists"', d => { kind(d).if = { and: [present, hazmat] }; });
  same('"or" inside "and"', d => { kind(d).if = { and: [present, { or: [hazmat, { equals: [{ from: 'pick.warehouseId' }, { literal: 'WH-1' }] }] }] }; });
  same('"notExists" with the branches swapped', d => { const k = kind(d); [k.if, k.then, k.else] = [absent, k.else, k.then]; });
  same('condition in words', d => { shipment(d).operations[5].if = { instruction: 'The shipment leaves the customs union.', inputs: { to: { from: 'shipment.order', path: ['el_o_shipping_address'] } } }; });
  expect('warning', 'compatibility', /op_item_code_kit: .*optional source/, d => { kind(d).if = { or: [present, hazmat] }; });
  expect('warning', 'compatibility', /op_item_code_kit: .*optional source/, d => { kind(d).if = absent; });
  expect('error', 'syntax', /"or" needs at least two conditions/, d => { kind(d).if = { or: [present] }; });
  expect('error', 'syntax', /more than one test: exists,notExists/, d => { kind(d).if = { ...present, ...absent }; });
  expect('error', 'syntax', /invalid condition/, d => { kind(d).if = { not: present }; });
  expect('error', 'reference', /"pick.box" is not defined here/, d => { kind(d).if = { or: [present, { exists: { from: 'pick.box' } }] }; });
  expect('error', 'reference', /"route" is not defined here/, d => { kind(d).if = { instruction: 'Depends on the route.', inputs: { route: { from: 'route' } } }; });

  // Roles, on the money type of the XML example.
  expect('error', 'syntax', /^def_o_money: has more than one element with the role "text"/, d => { elem(d, 'el_o_currency').role = 'text'; });
  expect('error', 'syntax', /^el_o_currency: has no "role"/, d => { delete elem(d, 'el_o_currency').role; });
  expect('info', 'syntax', /^el_o_currency: role "header" is not supported/, d => { elem(d, 'el_o_currency').role = 'header'; });

  // The integration file.
  folder = 'invoice-integration';
  const call = (d, id) => { const all = l => l.flatMap(c => [c, ...all(c.calls ?? [])]); return all(d.integration.flow.calls).find(c => c.id === id); };
  const face = (d, id) => d.integration.systems.flatMap(s => s.interfaces ?? []).find(i => i.id === id);
  const billing = d => call(d, 'call_billing_sapi'), crm = d => call(d, 'call_crm_sapi');
  assert(!run(() => {}).some(f => f.severity === 'error'));
  assert.equal(run(() => {}).filter(f => f.message.endsWith('has no mapping')).length, 5);
  console.log('ok  the integration has no errors and lists every part without a mapping');
  expect('warning', 'completeness', /^call_billing_sapi: part_s_invoice_request has no mapping/, d => { delete billing(d).fills; });
  expect('info', 'completeness', /^call_crm: part_crm_header has no mapping/, d => { every(d).find(u => u.id === 'udm_crm').definitions.find(x => x.id === 'def_crm_header').type.object.elements.forEach(e => { e.required = false; }); });
  const skip = { part: 'part_s_invoice_header', reason: 'Set by the HTTP client' };
  const skipped = run(d => { billing(d).notMapped = [skip]; });
  assert(!skipped.some(f => f.severity === 'error' || f.message.includes('part_s_invoice_header')));
  console.log('ok  nothing reported: part marked notMapped with a reason');
  expect('error', 'syntax', /notMapped has no "reason"/, d => { billing(d).notMapped = [{ part: skip.part }]; });
  expect('error', 'conflict', /part_s_invoice_request is filled or marked notMapped more than once/, d => { billing(d).fills.push(billing(d).fills[0]); });
  expect('error', 'conflict', /part_s_invoice_request is filled or marked notMapped more than once/, d => { billing(d).notMapped = [{ ...skip, part: 'part_s_invoice_request' }]; });
  expect('error', 'reference', /part_crm_response of call_crm is not available here/, d => { billing(d).fills[0].inputs.customer = { call: 'call_crm', part: 'part_crm_response' }; });
  assert.deepEqual(run(d => { call(d, 'call_papi').calls.reverse(); }).map(f => f.message).sort(), run(() => {}).map(f => f.message).sort());
  console.log('ok  the order in which calls are listed does not matter');
  expect('error', 'reference', /call_crm_sapi and call_billing_sapi need each other's results, so no order can work/, d => { crm(d).fills[0].inputs.request = { call: 'call_billing_sapi', part: 'part_s_invoice_created' }; });
  expect('error', 'reference', /part_s_invoice_created of call_billing_sapi is not available here/, d => { billing(d).fills[0].inputs.customer = { call: 'call_billing_sapi', part: 'part_s_invoice_created' }; });
  expect('error', 'reference', /call_crm has no part part_crm_body/, d => { crm(d).fills[1].inputs.customer.part = 'part_crm_body'; });
  expect('error', 'reference', /part_crm_path is not a part of if_s_customer/, d => { crm(d).fills[0].part = 'part_crm_path'; });
  expect('error', 'reference', /mapping map_other does not exist/, d => { crm(d).fills[0].mapping = 'map_other'; });
  expect('error', 'reference', /interface if_other does not exist/, d => { crm(d).interface = 'if_other'; });
  expect('error', 'reference', /system sys_other does not exist/, d => { d.integration.flow.startedBy = 'sys_other'; });
  expect('error', 'reference', /map_invoice_body has no input "extra"/, d => { billing(d).fills[0].inputs.extra = billing(d).fills[0].inputs.request; });
  expect('warning', 'completeness', /^call_billing_sapi: part_s_invoice_request: the origin of "customer" is not decided yet/, d => { delete billing(d).fills[0].inputs.customer; });
  expect('warning', 'completeness', /part_s_invoice_request: the origin of "request" is not decided yet/, d => { delete billing(d).fills[0].inputs; });
  assert.deepEqual(run(d => { delete billing(d).fills[0].inputs; billing(d).notMapped = [skip]; }).progress.get('int_eshop_invoice'), { mapped: 2, unchanged: 6, undecided: 1, missing: 4, skipped: 1 });
  console.log('ok  progress of the integration');
  expect('error', 'reference', /map_customer_path uses udm_p_invoices 0.1, but the integration uses 0.1.1/, d => { d.udm.push({ ...structuredClone(every(d).find(u => u.id === 'udm_p_invoices')), version: '0.1.1' }); d.integration.schemas[1] = { document: 'udm_p_invoices', version: '0.1.1' }; });
  expect('error', 'reference', /def_crm_other does not exist/, d => { face(d, 'if_crm').messages[1].parts[0].schema.definition = 'def_crm_other'; });
  expect('error', 'syntax', /duplicate id call_crm/, d => { call(d, 'call_billing').id = 'call_crm'; });
  expect('error', 'syntax', /unknown message kind "reply"/, d => { face(d, 'if_crm').messages[2].kind = 'reply'; });
  expect('warning', 'compatibility', /part_s_customer_path from map_customer_path: def_s_customer_header does not fit def_s_customer_path/, d => { face(d, 'if_s_customer').messages[0].parts[0].schema.definition = 'def_s_customer_header'; });
  expect('info', 'syntax', /part kind "cookies" is not supported/, d => { face(d, 'if_crm').messages[0].parts[1].kind = 'cookies'; });

  // "unchanged": the Experience API passes the order on to the Process API.
  const papi = d => call(d, 'call_papi'), order = { call: 'call_eapi', part: 'part_e_invoices_request' };
  const pass = d => { papi(d).fills = [{ part: 'part_p_invoices_request', unchanged: { ...order } }]; };
  const passed = run(pass);
  assert(!passed.some(f => f.severity === 'error' || f.message.includes('part_p_invoices_request')));
  console.log('ok  nothing reported: part passed on unchanged');
  const field = (d, id, change) => { pass(d); Object.assign(elem(d, id), change); };
  expect('warning', 'compatibility', /marked unchanged, but order\/paymentDue is optional in the source and required in the target/, d => field(d, 'el_p_invoices_order_payment_due', { required: true }));
  expect('warning', 'compatibility', /marked unchanged, but order\/purchaseDate can be null in the source but not in the target/, d => field(d, 'el_e_invoices_order_purchase_date', { nullable: true }));
  expect('warning', 'compatibility', /marked unchanged, but order\/orderItem\/quantity is integer in the source and string in the target/, d => { field(d, 'el_p_invoices_order_order_item_quantity', { type: { builtin: 'string' } }); });
  expect('warning', 'compatibility', /marked unchanged, but order\/orderDiscount is not in the target/, d => field(d, 'el_p_invoices_order_order_discount', { name: 'discount' }));
  expect('warning', 'compatibility', /marked unchanged, but order\/discount is not in the source/, d => field(d, 'el_p_invoices_order_order_discount', { name: 'discount' }));
  expect('error', 'syntax', /needs either "mapping" or "unchanged"/, d => { pass(d); papi(d).fills[0].mapping = 'map_customer_path'; });
  expect('error', 'syntax', /needs either "mapping" or "unchanged"/, d => { pass(d); delete papi(d).fills[0].unchanged; });
  expect('error', 'syntax', /is "unchanged" and cannot have "inputs"/, d => { pass(d); papi(d).fills[0].inputs = {}; });
  expect('error', 'reference', /part_crm_response of call_crm is not available here/, d => { pass(d); papi(d).fills[0].unchanged = { call: 'call_crm', part: 'part_crm_response' }; });

  // Schemas in another folder.
  const crmSchema = d => d.integration.schemas.find(s => s.document === 'udm_crm');
  const crmFile = 'schemas/crm-customers.udm.json';
  assert.deepEqual(run(d => { crmSchema(d).path = `./schemas/../${crmFile}`; }), run(() => {}));
  console.log('ok  the same file written in two ways');
  expect('error', 'reference', /udm_crm version 0.1 is in another folder and needs a "path"/, d => { delete crmSchema(d).path; });
  expect('error', 'reference', /schemas\/other.udm.json does not exist or is not valid JSON/, d => { Object.assign(crmSchema(d), { version: '0.9', path: 'schemas/other.udm.json' }); });
  // Moved files are found by ID and version.
  expect('warning', 'reference', /^old\/crm.udm.json does not exist, but udm_crm version 0.1 is in schemas\/crm-customers.udm.json; update the path/, d => { crmSchema(d).path = 'old/crm.udm.json'; });
  expect('warning', 'reference', /^map_customer_response: ..\/old\/crm.udm.json does not exist, but udm_crm version 0.1 is in ..\/schemas\/crm-customers.udm.json/, d => { d.open('mappings/crm.bmdl.json').mappings[1].schemas[0].path = '../old/crm.udm.json'; });
  expect('warning', 'reference', /^old.bmdl.json does not exist, but bmdl_crm version 0.1 is in mappings\/crm.bmdl.json/, d => { d.integration.mappingFiles[0].path = 'old.bmdl.json'; });
  const twice = d => { const all = d.search; d.search = e => all(e).flatMap(f => f.endsWith('crm-customers.udm.json') ? [f, f.replace('crm-customers', 'copy')] : f); d.files.set(d.search('.udm.json').find(f => f.endsWith('copy.udm.json')), structuredClone(d.open(crmFile))); };
  expect('error', 'reference', /old\/crm.udm.json does not exist, and udm_crm version 0.1 is in several places: schemas\/crm-customers.udm.json, schemas\/copy.udm.json/, d => { twice(d); crmSchema(d).path = 'old/crm.udm.json'; });
  expect('error', 'reference', /billing-invoices.udm.json contains udm_billing version 0.1, not udm_crm version 0.1/, d => { crmSchema(d).path = 'schemas/billing-invoices.udm.json'; });
  expect('error', 'reference', /contains udm_crm version 0.1, not udm_crm version 0.2/, d => { crmSchema(d).version = '0.2'; });
  for (const p of [`/${crmFile}`, `C:/${crmFile}`, `https://example.com/${crmFile}`, 'schemas\\crm-customers.udm.json', '', 5]) {
    expect('error', 'syntax', /the path of udm_crm must be relative/, d => { crmSchema(d).path = p; });
  }

  // Mapping files.
  const files = d => d.integration.mappingFiles;
  const cannotRead = run(d => { Object.assign(files(d)[1], { version: '0.9', path: 'mappings/other.bmdl.json' }); }).filter(f => f.severity === 'error');
  assert.equal(cannotRead.length, 1); assert.match(cannotRead[0].message, /^mappings\/other.bmdl.json does not exist or is not valid JSON/);
  console.log('ok  error reference: a missing mapping file is reported once');
  expect('error', 'reference', /schemas\/crm-customers.udm.json is not a mapping file/, d => { files(d)[0].path = 'schemas/crm-customers.udm.json'; });
  expect('error', 'reference', /billing.bmdl.json contains bmdl_billing version 0.1, not bmdl_crm version 0.1/, d => { files(d)[0].path = 'mappings/billing.bmdl.json'; });
  expect('error', 'reference', /contains bmdl_crm version 0.1, not bmdl_crm version 0.2/, d => { files(d)[0].version = '0.2'; });
  expect('error', 'reference', /bmdl_crm version 0.1 is not in this folder and needs a "path"/, d => { delete files(d)[0].path; });
  expect('error', 'syntax', /mappingFiles lists bmdl_crm more than once/, d => { files(d).push({ ...files(d)[0], version: '0.2' }); });
  expect('error', 'syntax', /an entry in mappingFiles has no "version"/, d => { delete files(d)[0].version; });
  expect('error', 'syntax', /the path of bmdl_crm must be relative/, d => { files(d)[0].path = '/mappings/crm.bmdl.json'; });
  expect('error', 'reference', /mapping map_customer_path does not exist/, d => { files(d).shift(); });
  expect('error', 'reference', /mapping map_customer_path does not exist/, d => { delete d.integration.mappingFiles; });
  expect('error', 'syntax', /duplicate id map_invoice_body/, d => { d.open('mappings/crm.bmdl.json').mappings[0].id = 'map_invoice_body'; });
  expect('warning', 'reference', /^map_customer_response: schemas\/crm-customers.udm.json does not exist, but udm_crm version 0.1 is in ..\/schemas/, d => { d.open('mappings/crm.bmdl.json').mappings[1].schemas[0].path = 'schemas/crm-customers.udm.json'; });
  expect('error', 'reference', /map_customer_path is in another file; "use" works within one file/, d => {
    d.open('mappings/billing.bmdl.json').mappings[0].operations.push({ id: 'op_other_file', use: { mapping: 'map_customer_path', inputs: { request: { from: 'request' } } } });
  });

  // A later mapping reads a field that nothing fills.
  const emptyRead = /^call_billing_sapi: map_invoice_body reads el_s_customer_data from part_s_customer_response, but map_customer_response does not fill it/;
  const crmMap = d => d.open('mappings/crm.bmdl.json').mappings[1];
  expect('warning', 'completeness', emptyRead, () => {});
  expect('warning', 'completeness', emptyRead, d => { crmMap(d).notMapped = [{ target: ['el_s_customer_data'], reason: 'Not needed' }]; });
  const quiet = (what, edit) => { assert(!run(edit).some(f => f.severity === 'error' || emptyRead.test(f.message))); console.log(`ok  nothing reported: ${what}`); };
  quiet('the field is filled', d => { crmMap(d).operations.push({ id: 'op_data', transform: { instruction: 'Copy the customer.', inputs: { customer: { from: 'customer' } }, target: ['el_s_customer_data'] } }); });
  quiet('the unfilled field is not read', d => { const m = d.open('mappings/billing.bmdl.json').mappings[0]; delete m.let; m.operations = m.operations.filter(o => o.id.startsWith('op_order')); });

  // Generated values and the mapping file's own version, on the first example.
  folder = '.';
  const generate = (what, more) => (d, i) => { const o = i.operations[2]; delete o.map; delete o.transform; o.transform = { function: 'generate', ...(what && { what }), ...more, target: currency }; };
  clean('a generated uuid in a text field', generate('uuid'));
  clean('a generated date turned into text', (d, i) => { i.let = [...(i.let ?? []), { name: 'now', function: 'generate', what: 'currentDateTime' }]; generate()(d, i); i.operations[2].transform = { function: 'formatDate', inputs: { value: { from: 'now' } }, format: 'yyyy-MM-dd', target: currency }; });
  expect('warning', 'compatibility', /dateTime does not fit string/, generate('currentDateTime'));
  expect('warning', 'compatibility', /integer does not fit string/, generate('randomNumber'));
  expect('info', 'syntax', /custom generated value "ticketNumber"/, generate('ticketNumber'));
  expect('error', 'syntax', /generate has no "what"/, generate());
  expect('error', 'syntax', /generate has no "inputs"/, generate('uuid', { inputs: {} }));
  expect('error', 'syntax', /mapping file has no "id"/, d => { delete d.bmdl.id; });
  expect('error', 'syntax', /mapping file has no "version"/, d => { delete d.bmdl.version; });

  // "oneOf" and "default", on a small schema: a source and a target that each have a card or an IBAN with a BIC.
  const small = edit => {
    const el = (id, required, more) => ({ id, name: id.slice(2), role: 'property', required, nullable: false, type: { builtin: 'string' }, ...more });
    const object = (id, p) => ({ id, name: id, type: { object: {
      elements: [el(`${p}_kind`, true), el(`${p}_card`, true), el(`${p}_iban`, true), el(`${p}_bic`, true), el(`${p}_note`, false)],
      composition: [{ kind: 'oneOf', required: true, options: [[`${p}_card`], [`${p}_iban`, `${p}_bic`]] }],
    } } });
    const doc = { id: 'udm_small', version: '0.1', definitions: [object('def_a', 'a'), object('def_b', 'b')] };
    const type = d => ({ document: 'udm_small', definition: d });
    const copy = n => ({ id: `op_${n}`, map: { source: { from: 'in', path: [`a_${n}`] }, target: [`b_${n}`] } });
    const text = n => ({ id: `op_${n}`, transform: { literal: 'x', target: [`b_${n}`] } });
    const m = { id: 'map_small', schemas: [{ document: 'udm_small', version: '0.1' }], inputs: [{ name: 'in', type: type('def_a') }], output: type('def_b'), operations: [] };
    const [a, b] = doc.definitions.map(d => d.type.object);
    m.operations = edit({ a, b, doc, m, copy, text, isCard: { equals: [{ from: 'in', path: ['a_kind'] }, { literal: 'CARD' }] } }) ?? ['kind', 'card', 'iban', 'bic', 'note'].map(copy);
    for (const [o, id] of [[a, 'def_ka'], [b, 'def_kb']]) if (o.limits) { // "limits" puts constraints on the kind
      doc.definitions.push({ id, type: o.elements[0].type, constraints: o.limits }); o.elements[0].type = { ref: { definition: id } }; delete o.limits;
    }
    return check({ ...load('.'), udm: [doc], bmdls: [{ id: 'bmdl_small', version: '0.1', mappings: [m] }] });
  };
  const gives = (what, edit, ...patterns) => {
    const got = small(edit).map(f => `${f.severity}: ${f.message}`);
    assert(got.length === patterns.length && patterns.every(p => got.some(g => p.test(g))), `${what}: ${JSON.stringify(got)}`);
    console.log(`ok  oneOf/default: ${what}`);
  };
  const [only, none, some] = [/^warning: .*only one is allowed, but more than one can be filled: b_card or b_iban \+ b_bic/, /^warning: .*one is required but not mapped/, /^warning: .*one is required but filled only in some cases/];
  const note = /^info: .*b_note is optional and not mapped$/;
  gives('each source option copied to its target option', () => {});
  gives('an option in each branch of one if', ({ copy, text, isCard }) => [copy('kind'), copy('note'), { id: 'op_if', if: isCard, then: [text('card')], else: [text('iban'), text('bic')] }]);
  gives('one option, always', ({ copy, text }) => [copy('kind'), copy('note'), text('card')]);
  gives('no option', ({ copy }) => [copy('kind'), copy('note')], none);
  gives('both options', ({ copy, text }) => [copy('kind'), copy('note'), text('card'), text('iban'), text('bic')], only);
  gives('both options, in separate ifs', ({ copy, text, isCard }) => [copy('kind'), copy('note'), { id: 'op_if', if: isCard, then: [text('card')] }, { id: 'op_if2', if: { notEquals: isCard.equals }, then: [text('iban'), text('bic')] }], only, some);
  gives('only one source option copied', ({ copy }) => [copy('kind'), copy('note'), copy('card')], some);
  gives('an option only half filled', ({ copy, text }) => [copy('kind'), copy('note'), text('iban')], some);
  gives('no else', ({ copy, text, isCard }) => [copy('kind'), copy('note'), { id: 'op_if', if: isCard, then: [text('card')] }], some);
  gives('an optional oneOf left empty', ({ b, copy }) => { b.composition[0].required = false; return [copy('kind'), copy('note')]; }, /b_card is optional/, /b_iban is optional/, /b_bic is optional/);
  gives('a source option copied to an ordinary required field', ({ b, copy }) => { delete b.composition; b.elements = b.elements.slice(0, 2); return [copy('kind'), copy('card')]; }, /^warning: .*b_card: optional source, required target/);
  gives('marked notMapped', ({ m, copy }) => { m.notMapped = [['b_card'], ['b_iban']].map(target => ({ target, reason: 'Added by Billing' })); return [copy('kind'), copy('note')]; });
  // Broken rules. The mapping does not use the source's oneOf, so only the rule itself is reported.
  gives('one option in the list', ({ a, copy, text }) => { a.composition[0].options.pop(); return [copy('kind'), copy('note'), text('card')]; }, /^error: def_a: oneOf needs at least two options/);
  gives('an element that is not there', ({ a, copy, text }) => { a.composition[0].options[0] = ['a_cash']; return [copy('kind'), copy('note'), text('card')]; }, /^error: def_a: oneOf: a_cash is not an element/);
  gives('an element in two options', ({ a, copy, text }) => { a.composition[0].options[0] = ['a_iban']; return [copy('kind'), copy('note'), text('card')]; }, /^error: def_a: oneOf: a_iban is in more than one option/);
  gives('no "required"', ({ a, copy, text }) => { delete a.composition[0].required; return [copy('kind'), copy('note'), text('card')]; }, /^error: def_a: oneOf: "required" must be/);
  gives('another kind of composition', ({ a }) => { a.composition.push({ kind: 'sequence' }); }, /^info: def_a: composition "sequence" is not supported/);
  gives('a source default is mentioned, not assumed', ({ a, b }) => { a.elements[4].default = ''; b.elements[4].required = true; }, /^warning: .*b_note: optional source, required target; the schema declares the default "", but this does not use it/);
  gives('the same without a default', ({ b }) => { b.elements[4].required = true; }, /^warning: .*b_note: optional source, required target/);
  gives('an empty target with a default', ({ b, copy, text }) => { b.elements[4].default = 'none'; return [copy('kind'), text('card')]; }, /b_note is optional and not mapped; the schema declares the default "none"/);
  gives('a default of the wrong type', ({ a }) => { a.elements[4].default = 5; }, /^error: a_note: default 5 does not fit its type/);
  gives('a default on a required field', ({ a }) => { a.elements[0].default = 'CARD'; }, /^info: a_kind: has a default that is never used/);

  // The status of an answer: ACK or NACK, from an HTTP status.
  folder = 'customer-integration';
  const reply = d => d.open('mappings/acknowledgement.bmdl.json').mappings[0].operations[0];
  assert(!run(() => {}).some(f => f.severity === 'error' || f.message.includes('part_e_customer_status') || f.message.includes('acknowledgement')));
  console.log('ok  nothing reported: ACK or NACK from the HTTP status');
  expect('warning', 'completeness', /^map_acknowledgement: el_e_customer_acknowledgement is required but filled only in some cases/, d => { delete reply(d).else; });
  expect('warning', 'completeness', /^call_eapi: part_e_customer_status has no mapping/, d => { delete call(d, 'call_eapi').fills; });
  expect('error', 'reference', /part_s_customer_status of call_sapi is not available here/, d => { call(d, 'call_eapi').fills[0].inputs.status = { call: 'call_sapi', part: 'part_s_customer_status' }; });
  expect('error', 'syntax', /status of if_e_customer has no "schema"/, d => { delete face(d, 'if_e_customer').status.schema; });
  expect('error', 'syntax', /if_p_customer: has a status but no response or error/, d => { face(d, 'if_p_customer').messages.splice(1); });

  // Literals, on the small schema: "b_kind" gets another type or limit.
  const limited = (literal, builtin, constraints, ...patterns) => gives(`literal ${JSON.stringify(literal)} into ${builtin}${constraints ? ` with ${constraints.map(c => c.kind)}` : ''}`, ({ b, copy, text }) => {
    b.elements[0].type = { builtin }; b.limits = constraints;
    return [{ id: 'op_kind', transform: { literal, target: ['b_kind'] } }, copy('note'), text('card')];
  }, ...patterns);
  const bad = text => new RegExp(`^warning: op_kind: b_kind: .*${text} \\[literalValue\\]$`);
  limited('X', 'string', [{ kind: 'enum', value: ['A', 'B'] }], bad('"X" is not one of A, B'));
  limited('A', 'string', [{ kind: 'enum', value: ['A', 'B'] }]);
  limited('LONG', 'string', [{ kind: 'maxLength', value: 2 }], bad('is longer than 2 characters'));
  limited('', 'string', [{ kind: 'minLength', value: 1 }], bad('is shorter than 1 characters'));
  limited('\u{1F600}\u{1F600}', 'string', [{ kind: 'maxLength', value: 2 }]);
  limited(150, 'integer', [{ kind: 'maximum', value: 100 }], bad('150 is more than 100'));
  limited(-1, 'integer', [{ kind: 'minimum', value: 0 }], bad('-1 is less than 0'));
  limited('x1', 'string', [{ kind: 'pattern', value: '[A-Z]+' }]);
  limited(null, 'string', undefined, bad('null is not allowed'));
  for (const [v, t] of [['2026-12-24', 'date'], ['2024-02-29', 'date'], ['10:30', 'time'], ['10:30:00Z', 'time'], ['2026-12-24T10:30:00+01:00', 'dateTime']]) limited(v, t);
  for (const [v, t] of [['2026-13-99', 'date'], ['2026-02-29', 'date'], ['25:00', 'time'], ['2026-12-24', 'dateTime'], ['tomorrow', 'dateTime']]) limited(v, t, undefined, bad(`is not a valid ${t}`));
  limited('ABC', 'integer', undefined, /b_kind: string does not fit integer \[typeMismatch\]/);
  limited(1.5, 'float');
  gives('null into a field that allows it', ({ b, copy, text }) => { b.elements[0].nullable = true; return [{ id: 'op_kind', transform: { literal: null, target: ['b_kind'] } }, copy('note'), text('card')]; });
  gives('an accepted literal', ({ copy, text }) => [{ id: 'op_kind', accepted: [{ check: 'literalValue', reason: 'Billing allows it' }], transform: { literal: null, target: ['b_kind'] } }, copy('note'), text('card')], /^accepted: .*null is not allowed.*: Billing allows it/);
  const fallback = literal => ({ b, copy, text }) => { b.elements[0].type = { builtin: 'string' }; b.limits = [{ kind: 'enum', value: ['A'] }]; return [{ id: 'op_kind', transform: { function: 'default', inputs: { value: { from: 'in', path: ['a_note'] }, fallback: { literal } }, when: ['missing'], target: ['b_kind'] } }, copy('note'), text('card')]; };
  gives('a fallback outside the allowed values of the target', fallback('B'), bad('"B" is not one of A'));
  gives('a fallback inside them', fallback('A'));
  const compared = (test, literal, type, constraints) => ({ a, copy, text }) => {
    a.elements[0].type = { builtin: type }; a.limits = constraints;
    return [text('kind'), copy('note'), { id: 'op_if', if: { [test]: [{ from: 'in', path: ['a_kind'] }, { literal }] }, then: [text('card')], else: [text('iban'), text('bic')] }];
  };
  const addressTypes = [{ kind: 'enum', value: ['BILLING', 'DELIVERY'] }];
  gives('comparison with a value outside the allowed ones', compared('equals', 'billing', 'string', addressTypes), /^warning: op_if: comparison with "billing", which is not one of BILLING, DELIVERY \[literalValue\]/);
  gives('comparison with an allowed value', compared('equals', 'BILLING', 'string', addressTypes));
  gives('comparison with a date', compared('lessThan', '2026-12-24', 'dateTime'), /comparison with "2026-12-24", which is not a valid dateTime/);
  gives('comparison with a valid dateTime', compared('lessThan', '2026-12-24T00:00:00Z', 'dateTime'));

  // Values described in words that fill an object, and the progress counts.
  const customerObject = how => ({ b, doc, copy, text }) => {
    b.elements[4] = { ...b.elements[4], required: true, type: { ref: { definition: 'def_c' } } };
    doc.definitions.push({ id: 'def_c', type: { object: { elements: [{ id: 'c_name', name: 'name', role: 'property', required: true, nullable: false, type: { builtin: 'string' } }] } } });
    return [copy('kind'), text('card'), { id: 'op_c', transform: { ...how, target: ['b_note'] } }];
  };
  const vague = /^info: op_c: b_note: described, not verifiable$/;
  gives('an object described in words', customerObject({ instruction: 'Transform the customer.' }), vague);
  gives('an object from an expression', customerObject({ language: 'x', expression: 'y' }), vague);
  gives('an object from a custom function', customerObject({ function: 'acme' }), vague, /custom function "acme"/);
  const counts = (what, edit, wanted) => {
    assert.deepEqual(small(edit).progress.get('map_small'), { mapped: 0, some: 0, described: 0, missing: 0, skipped: 0, ...wanted }, what);
    console.log(`ok  progress: ${what}`);
  };
  counts('an object described in words', customerObject({ instruction: 'x' }), { mapped: 2, described: 1 });
  counts('everything copied', () => {}, { mapped: 5 });
  counts('nothing mapped', () => [], { missing: 2 });
  counts('one option in each branch', ({ copy, text, isCard }) => [copy('kind'), { id: 'op_if', if: isCard, then: [text('card')], else: [text('iban'), text('bic')] }], { mapped: 4 });
  counts('in some cases, and left out', ({ m, copy, text, isCard }) => { m.notMapped = [{ target: ['b_note'], reason: 'x' }]; return [copy('kind'), { id: 'op_if', if: isCard, then: [text('card')] }]; }, { mapped: 1, some: 1, skipped: 1 });

  // Accepting a warning on one pair of a field copy.
  const pairs = (accepted, more) => ({ a, b }) => {
    delete a.composition; delete b.composition;
    for (const e of a.elements.slice(1)) e.required = false;
    return [{ id: 'op_copy', accepted, map: { source: { from: 'in' }, fields: ['kind', 'card', 'iban', 'bic', 'note'].map(n => ({ source: [`a_${n}`], target: [`b_${n}`] })) } }, ...more ?? []];
  };
  const [left, right] = ['b_iban', 'b_bic'].map(n => new RegExp(`^warning: op_copy: ${n}: optional source`)), taken = /^accepted: op_copy: b_card: optional source.*: always sent$/;
  const entry = { check: 'optionalToRequired', target: ['b_card'], reason: 'always sent' };
  gives('accepted for one field of a copy', pairs([entry]), taken, left, right);
  gives('accepted on a copy without a field', pairs([{ ...entry, target: undefined }]), /^error: op_copy: accepted "optionalToRequired" on a field copy has no "target"/, /b_card: optional source/, left, right);
  gives('accepted for a field that is not in the copy', pairs([entry, { ...entry, target: ['b_gone'] }]), taken, left, right, /^info: .*accepted "optionalToRequired" for b_gone no longer applies/);
  gives('a field named outside a copy', ({ copy, text }) => [{ ...copy('kind'), accepted: [entry] }, copy('note'), text('card')], /^error: op_kind: accepted "optionalToRequired" has a "target", which only a field copy needs/);

  // A whole object of the same type can be copied without listing its fields.
  gives('the short form of an object copy', ({ m }) => { m.output = { ...m.inputs[0].type }; return [{ id: 'op_all', map: { source: { from: 'in' } } }]; });

  // Conditional mappings into a oneOf: a complete option is not the same as an option that is always filled.
  const cond = (id, test, then, more) => ({ id, if: test, then, ...more });
  const base = (required, ops) => x => { x.b.composition[0].required = required; return [x.copy('kind'), x.copy('note'), ...ops(x)]; };
  const again = (text, n) => ({ ...text(n), id: `op_${n}_2` });
  const bank = text => [text('iban'), text('bic')];
  const not = c => ({ notEquals: c.equals });
  gives('required, bank only in an if', base(true, ({ text, isCard }) => [cond('op_if', isCard, bank(text))]), some);
  gives('required, elseIf without else', base(true, ({ text, isCard }) => [cond('op_if', isCard, [text('card')], { elseIf: [{ if: not(isCard), then: bank(text) }] })]), some);
  gives('required, else half filled', base(true, ({ text, isCard }) => [cond('op_if', isCard, [text('card')], { else: [text('iban')] })]), some);
  gives('required, IBAN always and BIC sometimes', base(true, ({ text, isCard }) => [text('iban'), cond('op_if', isCard, [text('bic')])]), some);
  gives('required, the same with an optional BIC', x => { x.b.elements[3].required = false; return base(true, ({ text, isCard }) => [text('iban'), cond('op_if', isCard, [text('bic')])])(x); });
  gives('required, only the optional BIC', x => { x.b.elements[3].required = false; return base(true, ({ text }) => [text('bic')])(x); }, some);
  gives('required, nested if without else', base(true, ({ text, isCard }) => [cond('op_if', isCard, [text('card')], { else: [cond('op_in', isCard, bank(text))] })]), some);
  gives('required, nested if with else', base(true, ({ text, isCard }) => [cond('op_if', isCard, [text('card')], { else: [cond('op_in', isCard, bank(text), { else: [again(text, 'card')] })] })]));
  gives('required, card always and bank sometimes', base(true, ({ text, isCard }) => [text('card'), cond('op_if', isCard, bank(text))]), only);
  gives('required, BIC optional in the source option', x => { x.a.elements[3].required = false; return base(true, ({ copy }) => ['card', 'iban', 'bic'].map(copy))(x); }, some);

  const [noBic, emptyBic, emptyIban] = [/^warning: .*b_bic is required when b_iban is used, but not mapped/, /^warning: .*b_bic is required when b_iban is used, but it can stay empty/, /^warning: .*b_iban is required when b_bic is used, but it can stay empty/];
  gives('optional, option half filled', base(false, ({ text }) => [text('iban')]), noBic);
  gives('optional, option half filled in an if', base(false, ({ text, isCard }) => [cond('op_if', isCard, [text('iban')])]), noBic);
  gives('optional, IBAN always and BIC sometimes', base(false, ({ text, isCard }) => [text('iban'), cond('op_if', isCard, [text('bic')])]), emptyBic);
  gives('optional, BIC in every branch', base(false, ({ text, isCard }) => [text('iban'), cond('op_if', isCard, [text('bic')], { else: [again(text, 'bic')] })]));
  gives('optional, both in one branch', base(false, ({ text, isCard }) => [cond('op_if', isCard, bank(text))]));
  gives('optional, in separate ifs', base(false, ({ text, isCard }) => [cond('op_if', isCard, [text('iban')]), cond('op_if2', isCard, [text('bic')])]), emptyBic, emptyIban);
  gives('optional, copied from one source option', base(false, ({ copy }) => [copy('iban'), copy('bic')]));
  gives('optional, copied after exists', base(false, ({ copy }) => [cond('op_if', { exists: { from: 'in', path: ['a_iban'] } }, [copy('iban'), copy('bic')])]));
  gives('optional, BIC from a source that can be absent', base(false, ({ copy, text }) => [text('iban'), copy('bic')]), emptyBic);
  gives('optional, BIC optional in the source option', x => { x.a.elements[3].required = false; return base(false, ({ copy }) => [copy('iban'), copy('bic')])(x); }, emptyBic);
  gives('optional, BIC marked notMapped', x => { x.m.notMapped = [{ target: ['b_bic'], reason: 'Added by Billing' }]; return base(false, ({ text }) => [text('iban')])(x); });
  counts('an option half filled', base(false, ({ text }) => [text('iban')]), { mapped: 3, missing: 1 });

  // The same object as a field "pay" of the target, filled as a whole or field by field.
  const wrapped = (required, ops) => x => {
    x.doc.definitions[1].name = 'B';
    x.doc.definitions.push({ id: 'def_w', name: 'W', type: { object: { elements: [{ id: 'w_pay', name: 'pay', role: 'property', required, nullable: false, type: { ref: { definition: 'def_b' } } }] } } });
    x.m.output = { document: 'udm_small', definition: 'def_w' };
    return JSON.parse(JSON.stringify(ops(x)), (k, v) => k === 'target' ? ['w_pay', ...v] : v);
  };
  const words = id => ({ id, transform: { instruction: 'Fill the payment.', target: [] } }), unclear = /^info: .*w_pay: described, not verifiable$/;
  const seldom = /^warning: .*w_pay is required but filled only in some cases$/;
  const inWords = wrapped(true, ({ isCard }) => [cond('op_if', isCard, [words('op_w')])]);
  gives('a required object described in words, in an if', inWords, unclear, seldom);
  counts('a required object described in words, in an if', inWords, { described: 1 });
  gives('an optional object described in words, in an if', wrapped(false, ({ isCard }) => [cond('op_if', isCard, [words('op_w')])]), unclear);
  gives('an object described in words in both branches', wrapped(true, ({ isCard }) => [cond('op_if', isCard, [words('op_w')], { else: [words('op_w2')] })]), unclear, unclear);
  gives('an object in words, or else field by field', wrapped(true, ({ copy, text, isCard }) => [cond('op_if', isCard, [words('op_w')], { else: [copy('kind'), copy('note'), text('card')] })]), unclear);
  gives('an object in words, or else incomplete', wrapped(true, ({ copy, isCard }) => [cond('op_if', isCard, [words('op_w')], { else: [copy('kind'), copy('note')] })]), unclear, none);
  gives('a required object without its option', wrapped(true, ({ copy, text, isCard }) => [copy('kind'), copy('note'), cond('op_if', isCard, [text('card')])]), some);
  const whole = sometimes => x => { x.m.output = { ...x.m.inputs[0].type }; const all = { id: 'op_all', map: { source: { from: 'in' } } }; return [sometimes ? cond('op_if', x.isCard, [all]) : all]; };
  counts('the whole target copied', whole(false), { mapped: 1 });
  counts('the whole target copied in an if', whole(true), { some: 1 });
  gives('the whole target copied in an if', whole(true), /^warning: .*\(whole target\) is filled only in some cases/);
}
