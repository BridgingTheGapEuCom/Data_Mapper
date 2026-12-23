// Checks the BMDL draft without interpreting it: no payload is read or mapped.
// Run: node check.mjs [folder]   report on one example, by default the one in this folder
//      node check.mjs --test     check all examples and confirm that each agreed rule is reported
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const here = new URL('.', import.meta.url).pathname;
const load = (folder = '.') => {
  const dir = path.resolve(here, folder), read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  return { udm: fs.readdirSync(dir).filter(f => f.endsWith('.udm.json')).sort().map(read), bmdl: read('mapping.bmdl.json') };
};

function check({ udm, bmdl }) {
  const findings = [];
  let current = null; // operation or mapping being checked: { id, accepted, used }
  const report = (severity, rule, text, id = current?.id) => {
    const message = id ? `${id}: ${text}` : text;
    if (!findings.some(f => f.rule === rule && f.message === message)) findings.push({ severity, rule, message });
  };
  // Compatibility warnings carry a code, so the operation they belong to can accept them with a reason.
  const codes = ['typeMismatch', 'notAList', 'optionalToRequired', 'comparison', 'noMatch'];
  const warn = (code, message) => {
    const a = current?.accepted.find(x => x.check === code);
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

  // Versions of one document share IDs; anything else must not.
  const ids = new Map(), docs = new Map(), mappings = new Map();
  const unique = (id, owner) => {
    const seen = ids.get(id) ?? ids.set(id, new Set()).get(id);
    const clash = seen.has(owner.key) || [...seen].some(k => docs.get(k)?.id !== owner.id);
    if (clash) report('error', 'syntax', `duplicate id ${id}`);
    seen.add(owner.key);
  };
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
      });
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
  function schemas(m) {
    const versions = new Map(), defs = new Map();
    for (const s of m.schemas) {
      need(s, ['document', 'version'], `schemas of ${m.id}`);
      if (versions.has(s.document)) stop('syntax', `${m.id} lists ${s.document} more than once`);
      const doc = docs.get(`${s.document}@${s.version}`) ?? stop('reference', `${s.document} version ${s.version} does not exist`);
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
  const elements = t => resolve(t)?.object?.elements ?? [];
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
    if (x && y && x !== y && !(numeric.includes(x) && numeric.includes(y)) && !(x === 'date' && y === 'string')) warn('comparison', `comparison of ${x} with ${y}`);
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
        fits(inputs.fallback[0], inputs.value[0], `${where} (default)`);
        return inputs.value[0];
      }
      case 'multiply': expect('values', { builtin: 'decimal' }); return inputs.values.some(x => !kind(x)) ? null : { builtin: inputs.values.every(x => kind(x) === 'integer') ? 'integer' : 'decimal' };
      case 'toString': need(inputs, ['value'], 'toString'); return STR;
      case 'lookup': expect('value', STR); return STR;
      case 'formatDate': expect('value', { builtin: 'date' }); return STR;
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

  // A lookup that does not say what happens when nothing matches.
  const unanswered = f => ['find', 'lookup'].includes(f.function) && f.onNoMatch === undefined;
  const warnNoMatch = (name, where) => warn('noMatch', `the lookup "${name}" may find nothing, but ${where} is required`);

  // ---- operations; returns { all, sure }: targets possibly filled, and filled in every branch ----
  const show = p => p.join('/') || '(whole target)';
  const covers = (list, p) => list.some(q => q.every((x, i) => x === p[i]));
  const full = (type, prefix, sure) => elements(type).every(e => {
    const p = [...prefix, e.id];
    return !e.required || covers(sure, p) || (resolve(e.type)?.object && full(e.type, p, sure));
  });
  const overlaps = (a, b) => a.every((x, i) => i >= b.length || x === b[i]);
  const kinds = ['map', 'transform', 'forEach', 'use', 'if'];
  function operations(ops, scope, target, stack) {
    const all = [], sure = [], units = [], partial = [];
    const add = r => {
      for (const p of r.all) if (all.some(q => overlaps(p, q))) report('error', 'conflict', `${show(p)} is filled more than once`);
      all.push(...r.all); sure.push(...r.sure); units.push(...r.units ?? []); partial.push(...r.partial ?? []);
    };
    const write = p => add({ all: [p], sure: [p] });
    for (const op of ops) guard(() => {
      const outer = current;
      current = { id: op.id, accepted: op.accepted ?? [], used: new Set() };
      try {
        for (const a of op.accepted ?? []) {
          if (!codes.includes(a.check)) stop('syntax', `accepted has unknown check "${a.check}"`);
          if (!a.reason?.trim()) stop('syntax', `accepted "${a.check}" has no "reason"`);
        }
        one(op);
        current.accepted.filter(a => !current.used.has(a)).forEach(a => report('info', 'compatibility', `accepted "${a.check}" no longer applies: ${a.reason}`));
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
        return add({ all: paths, sure: paths.filter(p => rs.every(r => r.sure.some(q => show(q) === show(p)))), units: [...units, ...rs.flatMap(r => r.units)], partial: [...partial, ...rs.flatMap(r => r.partial)] });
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
          fits(sources.at(-1)?.type ?? source, targets.at(-1)?.type ?? target, show(p));
          const base = o.source.from ? scopeType(o.source, scope) : null, whole = [...(o.source.path ?? []), ...(o.fields ? sourcePath : [])];
          if (base?.unanswered && targets.at(-1)?.required) warnNoMatch(o.source.from, show(p));
          const absent = base?.absent && !known(scope, o.source.from);
          const optional = steps(base, whole).some((e, i) => (!e.required || e.nullable) && !known(scope, key({ from: o.source.from, path: whole.slice(0, i + 1) })));
          if ((absent || optional) && targets.at(-1)?.required) warn('optionalToRequired', `${show(p)}: optional source, required target`);
        };
        if (!o.fields) {
          if (o.exclude) stop('syntax', 'map has "exclude" but no "fields"');
          if (o.source.from) assign(scopeType(o.source, scope), o.source.path, []); else fits(from, to, where);
          return write(path);
        }
        if (!o.fields.length) stop('syntax', 'map has empty "fields"');
        const exclude = o.exclude ?? [];
        exclude.forEach(id => steps(from, [id]));
        for (const f of o.fields) guard(() => {
          need(f, ['source', 'target'], 'field pair');
          if (!f.source.length || !f.target.length) stop('syntax', 'field pair has an empty path');
          assign(from, f.source, f.target);
          if (exclude.includes(f.source[0])) report('error', 'conflict', `${f.source[0]} is both copied and excluded`);
          write([...path, ...f.target]);
        });
        for (const e of elements(from)) {
          if (!exclude.includes(e.id) && !o.fields.some(f => f.source?.[0] === e.id)) report('info', 'completeness', `${e.id} is not in this copy`);
        }
        return;
      } else if (k === 'transform') {
        fits('literal' in o ? literalType(o.literal) : result(o, scope, where), to, where);
        // "default" already says what to do with an absent value.
        if (o.function && o.function !== 'default' && steps(target, path).at(-1)?.required) {
          if (unanswered(o)) warnNoMatch(o.function, where);
          const names = Object.values(o.inputs ?? {}).flat().map(x => x.from).filter(n => n && scopeType({ from: n }, scope)?.unanswered);
          new Set(names).forEach(n => warnNoMatch(n, where));
        }
      } else if (k === 'forEach') {
        need(o, ['source', 'as', 'operations'], 'forEach');
        complete(o, define(scope, o.as, itemType(operand(o.source, scope), 'forEach source')), itemType(to, where), stack);
      } else {
        need(o, ['mapping', 'inputs'], 'use');
        const m = mappings.get(o.mapping) ?? stop('reference', `mapping ${o.mapping} does not exist`);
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
    return { all, sure, units, partial };
  }

  // ---- completeness, including "notMapped" ----
  function complete(owner, scope, target, stack) {
    scope = letValues(owner.let, scope);
    const { all, sure, units, partial } = operations(owner.operations, scope, target, stack);
    const skipped = [];
    for (const n of owner.notMapped ?? []) guard(() => {
      need(n, ['target'], 'notMapped');
      if (!n.reason?.trim()) stop('syntax', 'notMapped has no "reason"');
      steps(target, n.target);
      if (all.some(p => overlaps(p, n.target))) stop('conflict', `${show(n.target)} is filled but marked notMapped`);
      skipped.push(n.target);
    });
    const among = (list, p) => list.some(q => show(q) === show(p));
    const walk = (type, prefix) => elements(type).forEach(e => {
      const p = [...prefix, e.id];
      if (covers(sure, p) || covers(skipped, p)) return;
      if (!e.required && among(units, p) && !among(partial, p)) return;
      const inside = all.some(q => q.length > p.length && overlaps(p, q));
      if (resolve(e.type).object && (e.required || inside)) walk(e.type, p);
      else if (e.required) report('warning', 'completeness', `${show(p)} is required but ${covers(all, p) ? 'filled only in some cases' : 'not mapped'}`);
      else if (!covers(all, p)) report('info', 'completeness', `${show(p)} is optional and not mapped`);
    });
    walk(target, []);
  }
  function mapping(m, stack = []) {
    need(m, ['schemas', 'inputs', 'output', 'operations'], `mapping ${m.id}`);
    const outer = [view, current];
    try {
      current = { id: m.id, accepted: [], used: new Set() };
      view = schemas(m);
      complete(m, Object.fromEntries(m.inputs.map(i => [i.name, named(i.type)])), named(m.output), [...stack, m.id]);
    } finally { [view, current] = outer; }
  }
  bmdl.mappings.forEach(m => guard(() => mapping(m)));
  return findings;
}

const findings = check(load(process.argv.slice(2).find(a => a !== '--test')));
findings.forEach(f => console.log(`${f.severity}: [${f.rule}] ${f.message}`));
const count = s => findings.filter(f => f.severity === s).length;
console.log(`${count('error') ? 'INCOMPLETE' : 'OK'}: ${count('error')} errors, ${count('warning')} warnings, ${count('accepted')} accepted, ${count('info')} info`);
if (count('error')) process.exitCode = 1;

if (process.argv.includes('--test')) {
  let folder = '.';
  const run = edit => { const d = load(folder); edit(d, d.bmdl.mappings[1], d.bmdl.mappings[0]); return check(d); };
  const elem = (d, id) => d.udm.flatMap(u => u.definitions).flatMap(x => x.type.object?.elements ?? []).find(e => e.id === id);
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
  assert.deepEqual(shape, ['carrier_scac', 'declared_value', 'generated_timestamp', 'handling_flags', 'manifest_id', 'shipment_id'].map(x => `info op_${x}`));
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
}
