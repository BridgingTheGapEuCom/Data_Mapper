// The rules of the BMDL draft, without interpreting it: no payload is read or mapped. It uses no file system, so the
// command check.mjs and the GUI share it. Paths use "/" on every system.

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
// read; exists(file); list(folder) returns [{ name, folder: true or false }].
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
  return { dir, udm: all('.udm.json'), bmdls, bmdl: bmdls[0], integration, open, exists, search, all, files };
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
export const codes = ['typeMismatch', 'notAList', 'optionalToRequired', 'comparison', 'noMatch', 'literalValue'];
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

export function check({ dir: root, udm: local, bmdls, integration, open, exists, search, all: allIn, files }) {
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
  const usable = new Set(); // the valid oneOf rules
  const FORMATS = { udm: ['0.1', '0.2'], links: ['0.1', '0.2'] }, READING = 3; // the versions of the formats, and of the way to read an original
  const limitKinds = ['enum', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum'];
  const builtins = ['string', 'integer', 'decimal', 'float', 'boolean', 'date', 'time', 'dateTime', 'binary', 'any'];
  // A name that is used twice. XML can use one name for an attribute and for an element of the same object.
  const twice = (all, same) => all.filter((x, i) => x.name && all.slice(0, i).some(y => y.name === x.name && same(x, y)));
  // What is not known here is not checked. That is said, because it can be a mistake, or something of a newer version.
  const strange = (x, keys, id, where = '') => { if (x && typeof x === 'object') for (const k of Object.keys(x)) if (x[k] !== undefined && !keys.includes(k)) report('info', 'syntax', `${where}"${k}" is not known here, so it is not checked`, id); };
  const above = (low, high) => typeof low === 'number' && typeof high === 'number' && low > high;
  for (const doc of udm) guard(() => {
    need(doc, ['id', 'version'], `UDM document ${doc.id}`);
    const key = `${doc.id}@${doc.version}`, defs = new Map();
    if (docs.has(key)) stop('syntax', `${doc.id} has two documents with version ${doc.version}`);
    docs.set(key, { id: doc.id, defs });
    if (doc.udmVersion !== undefined && !FORMATS.udm.includes(doc.udmVersion)) report('warning', 'syntax', `is written in version ${doc.udmVersion} of UDM, and only ${FORMATS.udm.join(' and ')} are known here. Not all of it is checked.`, doc.id);
    if (doc.definitions.some(d => d.type.object?.entries) && (doc.udmVersion === undefined || doc.udmVersion === '0.1')) report('warning', 'syntax', `has dynamic entries ("entries"), so "udmVersion" has to be 0.2`, doc.id);
    strange(doc, ['udmVersion', 'id', 'version', 'name', 'source', 'definitions'], doc.id);
    strange(doc.source, ['format', 'main', 'others', 'links'], doc.id, 'source: ');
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
    for (const d of doc.definitions) {
      unique(d.id, { key, id: doc.id }); defs.set(d.id, { ...d, doc: doc.id });
      strange(d, ['id', 'name', 'type', 'constraints'], d.id);
      if (d.type.object?.elements.filter(e => e.role === 'text').length > 1) report('error', 'syntax', 'has more than one element with the role "text"', d.id);
      d.type.object?.elements.forEach(e => {
        strange(e, ['id', 'name', 'role', 'required', 'nullable', 'type', 'default', 'description', 'sensitive'], e.id);
        if (!e.role) report('error', 'syntax', 'has no "role"', e.id);
        else if (!['property', 'element', 'attribute', 'text'].includes(e.role)) report('info', 'syntax', `role "${e.role}" is not supported`, e.id);
        unique(e.id, { key, id: doc.id });
        for (const k of ['required', 'nullable']) if (typeof e[k] !== 'boolean') report('error', 'syntax', `"${k}" must be true or false`, e.id);
        if (e.sensitive !== undefined && typeof e.sensitive !== 'boolean') report('error', 'syntax', '"sensitive" must be true or false', e.id);
        if (e.description !== undefined && typeof e.description !== 'string') report('error', 'syntax', 'description is not text', e.id);
      });
      const free = d.type.object?.entries;
      if (free !== undefined) guard(() => {
        const bad = text => { throw Object.assign(new Error(text), { rule: 'syntax', id: free?.id ?? d.id }); };
        if (typeof free !== 'object' || free === null || Array.isArray(free)) bad('dynamic entries: "entries" is not an object');
        strange(free, ['id', 'key', 'value'], free.id ?? d.id, 'dynamic entries: ');
        for (const [what, x] of [['entries', free], ['key', free.key], ['value', free.value]]) {
          if (!x || typeof x !== 'object') bad(`dynamic entries: "${what}" is missing`);
          if (typeof x.id !== 'string' || !x.id) bad(`dynamic entries: "${what}" has no "id"`);
          unique(x.id, { key, id: doc.id });
        }
        strange(free.key, ['id', 'type', 'description', 'sensitive'], free.key.id); strange(free.value, ['id', 'type', 'nullable', 'description', 'sensitive'], free.value.id);
        if (typeof free.value.nullable !== 'boolean') report('error', 'syntax', '"nullable" must be true or false', free.value.id);
        for (const x of [free.key, free.value]) {
          if (x.sensitive !== undefined && typeof x.sensitive !== 'boolean') report('error', 'syntax', '"sensitive" must be true or false', x.id);
          if (x.description !== undefined && typeof x.description !== 'string') report('error', 'syntax', 'description is not text', x.id);
        }
      });
      const members = new Set();
      for (const c of d.type.object?.composition ?? []) guard(() => {
        if (c.kind !== 'oneOf') return report('info', 'syntax', `composition "${c.kind}" is not supported`, d.id);
        strange(c, ['kind', 'required', 'options'], d.id, 'oneOf: ');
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
    // What a type says, down to the next element or definition, which is reported by itself.
    const checkType = (t, id) => {
      strange(t, [['array', 'ref', 'builtin', 'object'].find(k => t?.[k] !== undefined)], id, 'type: ');
      strange(t?.array, ['items', 'minItems', 'maxItems'], id, 'list: '); strange(t?.ref, ['definition'], id, 'reference: '); strange(t?.object, ['elements', 'composition', 'entries'], id, 'object: ');
      if (t?.array) {
        if (above(t.array.minItems, t.array.maxItems)) report('error', 'syntax', `needs at least ${t.array.minItems} items but allows at most ${t.array.maxItems}`, id);
        checkType(t.array.items, id);
      } else if (t?.ref) {
        if (!defs.has(t.ref.definition)) report('error', 'reference', `its type ${t.ref.definition} does not exist in this schema`, id);
      } else if (t?.builtin !== undefined) {
        if (!builtins.includes(t.builtin)) report('warning', 'syntax', `type "${t.builtin}" is not known`, id);
      } else if (!t?.object) report('error', 'syntax', 'has no type', id);
    };
    for (const d of doc.definitions) {
      const elements = d.type.object?.elements ?? [], limit = kind => (d.constraints ?? []).find(c => c.kind === kind)?.value;
      checkType(d.type, d.id);
      for (const c of d.constraints ?? []) { if (!limitKinds.includes(c?.kind)) report('info', 'syntax', `the limit "${c?.kind}" is not known here, so it is not checked`, d.id); else strange(c, ['kind', 'value'], d.id, `${c.kind}: `); }
      for (const [low, high] of [['minLength', 'maxLength'], ['minimum', 'maximum']]) if (above(limit(low), limit(high))) report('error', 'syntax', `${low} ${limit(low)} is more than ${high} ${limit(high)}`, d.id);
      for (const e of elements) {
        if (typeof e.name !== 'string' || !e.name.trim()) report('error', 'syntax', 'has no name', e.id);
        checkType(e.type, e.id);
      }
      const { key: k, value: v } = d.type.object?.entries ?? {};
      for (const x of [k, v]) if (x?.id) checkType(x.type, x.id);
      if (k?.id && k.type) {
        let t = k.type;
        for (const seen = new Set(); t?.ref && defs.has(t.ref.definition) && !seen.has(t); ) { seen.add(t); t = defs.get(t.ref.definition).type; }
        if (!t?.ref && t?.builtin !== 'string') report('error', 'syntax', 'the name of a field is always a text, so its type has to be "string"', k.id);
      }
      for (const e of twice(elements.filter(e => e.role !== 'text'), (x, y) => (x.role === 'attribute') === (y.role === 'attribute'))) report('warning', 'syntax', `the name "${e.name}" is used twice in this object`, e.id);
    }
    for (const d of twice(doc.definitions, () => true)) report('warning', 'syntax', `the name "${d.name}" is used by two definitions`, d.id);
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
  const choices = t => (resolve(t)?.object?.composition ?? []).filter(c => usable.has(c));
  const elements = t => {
    const o = resolve(t)?.object;
    if (!o?.composition && !o?.entries) return o?.elements ?? [];
    if (!derived.has(o)) derived.set(o, partsOf(o).map(e => {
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
    const expect = (k, t) => inputs[k].forEach(x => fits(x, t, `${where} (${f.function})`));
    if (Object.hasOwn(functions, f.function)) {
      const { inputs: wanted, needs = [] } = functions[f.function];
      need(f, needs, f.function);
      need(inputs, Object.keys(wanted).filter(k => !wanted[k].optional), f.function);
      for (const [k, { type }] of Object.entries(wanted)) if (type) expect(k, { builtin: type });
    }
    switch (f.function) {
      case 'concat': case 'lookup': case 'toString': return STR;
      case 'split': return { array: { items: STR } };
      case 'itemAt': return itemType(inputs.items[0], 'itemAt input');
      case 'default': {
        const unknown = [f.when ?? []].flat().find(w => !fallbackCases.includes(w));
        if (unknown !== undefined) stop('syntax', `default has unknown case "${unknown}"`);
        if (!f.when?.length) report('info', 'syntax', `${where}: fallback cases not specified`);
        const fallback = [f.inputs.fallback].flat()[0];
        if ('literal' in fallback) literalFits(fallback.literal, inputs.value[0], `${where} (default)`); else fits(inputs.fallback[0], inputs.value[0], `${where} (default)`);
        return inputs.value[0];
      }
      case 'multiply': return inputs.values.some(x => !kind(x)) ? null : { builtin: inputs.values.every(x => kind(x) === 'integer') ? 'integer' : 'decimal' };
      case 'formatDate': if (!['dateTime', 'time'].includes(kind(inputs.value[0]))) expect('value', { builtin: 'date' }); return STR;
      case 'generate': {
        if (f.inputs) stop('syntax', 'generate has no "inputs"');
        const builtin = generated[f.what];
        if (!builtin) report('info', 'syntax', `${where}: custom generated value "${f.what}"`);
        return builtin ? { builtin } : null;
      }
      case 'toInteger': return { builtin: 'integer' };
      case 'find': case 'filter': {
        const item = itemType(inputs.items[0], `${f.function} input`);
        condition(f.where, define(scope, f.as, item));
        return f.function === 'find' ? item : inputs.items[0];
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
      for (const p of r.all) if (all.some(q => overlaps(p, q))) report('error', 'conflict', `${show(p)} is filled more than once`, current?.id, { target: [...base, ...p] });
      all.push(...r.all); sure.push(...r.sure); units.push(...r.units ?? []); partial.push(...r.partial ?? []);
    };
    // An object or a list whose content nobody can check, because the value is described in words or its type is unknown.
    const verify = (from, to, p) => {
      if (kind(from) || !['object', 'list'].includes(kind(to))) return fits(from, to, show(p));
      described.push(p);
      report('info', 'completeness', `${show(p)}: described, not verifiable`, current?.id, { target: [...base, ...p] });
    };
    const write = (p, from) => add({ all: [p], sure: [p], gates: [{ path: p, on: from?.gates ?? [] }], maybe: from?.maybe ? [p] : [], tagged: (from?.tags ?? []).map(t => ({ ...t, path: p })) });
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
        const outer = base;
        try {
          base = [...base, ...path];
          complete(o, define(scope, o.as, itemType(operand(o.source, scope), 'forEach source')), itemType(to, where), stack);
        } finally { base = outer; }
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
  // What each mapping and each loop can read, by its ID: the type of every name. A row or a group has the types of its own names.
  const scopes = new Map();
  const progress = new Map(), zero = () => ({ mapped: 0, some: 0, described: 0, missing: 0, skipped: 0 });
  let tally = zero(); // target fields of the mapping being checked
  function complete(owner, scope, target, stack) {
    scope = letValues(owner.let, scope);
    scopes.set(current.id, { ...scope });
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
      if (both) report('warning', 'completeness', `only one is allowed, but more than one can be filled: ${text}`, current?.id, { target: [...base, ...prefix] });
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
        report('warning', 'completeness', `${show(p)} is required but ${covers(all, p) ? 'filled only in some cases' : 'not mapped'}`, current?.id, { target: [...base, ...p] });
      } else if (!covers(all, p)) {
        open.push(p);
        // The oneOf warning already covers a required one; without it, another option may be in use.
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
    const outer = [view, current, tally, base];
    try {
      current = { id: m.id, at: { mapping: m.id }, accepted: [], used: new Set() };
      view = schemas(m, home.get(m).dir);
      tally = zero(); base = [];
      const open = complete(m, Object.fromEntries(m.inputs.map(i => [i.name, named(i.type)])), named(m.output), [...stack, m.id]);
      if (!stack.length) { unfilled.set(m.id, open); progress.set(m.id, tally); }
    } finally { [view, current, tally, base] = outer; }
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
        const optional = p.type && resolve(p.type).object && elements(p.type).every(e => !e.required) && !choices(p.type).some(c => c.required);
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
