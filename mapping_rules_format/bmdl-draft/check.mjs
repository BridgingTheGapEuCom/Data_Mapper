// Checks the BMDL draft without interpreting it: no payload is read or mapped.
// Run: node check.mjs [folder]   report on one example, by default the one in this folder
//      node check.mjs [folder] --examples   the same, without files that are not in example-files.json
//      node check.mjs --test     check all examples and confirm that each agreed rule is reported
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { check, open, states } from './check-core.mjs';
import { feelName, readFeel } from './feel.mjs';

// The parser for expressions is a package of the application. Everything else works without it.
const feel = await import('../../app/node_modules/lezer-feel/dist/index.js').then(m => m.parser, () => undefined);

const here = path.dirname(fileURLToPath(import.meta.url));
// The tests only see the examples of this project. Somebody can have more files in the same folders.
const testing = process.argv.includes('--test'), only = testing || process.argv.includes('--examples'), examples = path.resolve(here, '..'), listed = JSON.parse(fs.readFileSync(path.join(examples, 'example-files.json'), 'utf8'));
const ours = (f, folder = false) => { if (!only) return true; const at = path.relative(examples, f).split(path.sep).join('/'); return folder ? listed.some(l => l.startsWith(`${at}/`)) : !/\.(json|xml)$/.test(f) || listed.includes(at); };
const load = (folder = '.') => open(path.resolve(here, folder).split(path.sep).join('/'), {
  feel,
  parse: f => { try { return ours(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : undefined; } catch { return undefined; } },
  exists: f => fs.existsSync(f) && (ours(f) || fs.statSync(f).isDirectory()),
  list: f => fs.readdirSync(f, { withFileTypes: true }).filter(e => ours(path.join(f, e.name), e.isDirectory())).map(e => ({ name: e.name, folder: e.isDirectory() })),
});

const findings = check(load(process.argv.slice(2).find(a => !a.startsWith('--'))));
findings.forEach(f => console.log(`${f.severity}: [${f.rule}] ${f.message}`));
findings.progress.forEach((t, id) => console.log(`progress: ${id}: ${Object.entries(states).filter(([k]) => t[k] || k === 'mapped').map(([k, w]) => `${t[k]} ${w}`).join(', ')}`));
const count = s => findings.filter(f => f.severity === s).length;
console.log(`${count('error') ? 'INCOMPLETE' : 'OK'}: ${count('error')} errors, ${count('warning')} warnings, ${count('accepted')} accepted, ${count('info')} info`);
if (count('error')) process.exitCode = 1;

if (testing) {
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
  // The status of the source is any text, and the target allows four. Such findings are true, so the examples have them, too.
  const unsaid = f => f.severity === 'info' && /: the source does not say /.test(f.message);
  const clean = (what, edit) => { assert.deepEqual(run(edit).filter(f => !unsaid(f)), []); console.log(`ok  nothing reported: ${what}`); };
  const weight = { from: 'item', path: ['el_s_weight'] }, currency = ['el_t_currency'];
  const when = (v, literal) => ({ if: { equals: [weight, { literal: v }] }, then: [{ transform: { literal, target: currency } }] });
  const customer = m => m.operations[2].forEach.operations;

  clean('the draft itself', () => {});
  assert.deepEqual(run(() => {}).map(f => f.message.split(':')[0]), ['op_order_status']);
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
  const from = source => d => { d.udm[0].source = source; };
  clean('a schema with its originals', from({ format: 'json-schema', main: 'README.md', others: ['../complex_example/source.xsd'] }));
  expect('warning', 'reference', /^udm_eshop_batch: the original originals\/a\.xsd does not exist/, from({ format: 'xsd', main: 'README.md', others: ['originals/a.xsd'] }));
  expect('error', 'syntax', /source: the path of an original must be relative and use "\/": C:\\a\.xsd/, from({ format: 'xsd', main: 'C:\\a.xsd' }));
  expect('error', 'syntax', /source: the path of an original .*: undefined/, from({ format: 'xsd' }));
  expect('error', 'syntax', /source: "format" must say which format it was/, from({ main: 'README.md' }));
  expect('error', 'syntax', /source: "others" must be a list/, from({ format: 'xsd', main: 'README.md', others: 'a.xsd' }));
  // The links to an original. "companion" is what their file contains; without it, there is none.
  const linked = (companion, links = 'links.source.json') => d => {
    const { open, exists } = d, own = p => p === 'links.source.json';
    d.udm[0].source = { format: 'xsd', main: 'README.md', links };
    d.open = (p, base) => own(p) ? companion : open(p, base);
    d.exists = (p, base) => own(p) ? companion !== undefined : exists(p, base);
  };
  const links = { sourceVersion: '0.1', document: 'udm_eshop_batch', version: '0.1', files: [{ path: 'README.md', sha256: '' }], imported: {} };
  clean('a schema with links to its original', linked(links));
  expect('warning', 'reference', /^udm_eshop_batch: the links to the original cannot be used: links\.source\.json does not exist/, linked());
  expect('warning', 'reference', /cannot be used: the path must be relative and use "\/": \/a\.source\.json/, linked(links, '/a.source.json'));
  expect('warning', 'reference', /links\.source\.json is not a file with links/, linked([]));
  expect('warning', 'reference', /has the version 0\.3, which is not known here/, linked({ ...links, sourceVersion: '0.3' }));
  clean('links of an import with a known reading', linked({ ...links, sourceVersion: '0.2', import: { reading: 6 } }));
  for (const reading of [undefined, 0, 7, '3']) expect('warning', 'reference', /was made by another version of the import, which is not known here/, linked({ ...links, sourceVersion: '0.2', import: { reading } }));
  expect('warning', 'reference', /is for udm_other 0\.1, not for udm_eshop_batch 0\.1/, linked({ ...links, document: 'udm_other' }));
  expect('warning', 'reference', /links\.source\.json is not complete/, linked({ ...links, imported: undefined }));
  expect('warning', 'reference', /is about other files than the originals/, linked({ ...links, files: [] }));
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
  clean('description on a mapping', (d, i, m) => { m.description = 'One run per order and warehouse'; });
  expect('error', 'syntax', /description is not text/, (d, i, m) => { m.description = 5; });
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
  {
  const custom = (i, more = {}) => { const t = i.operations[1].transform; i.operations[1].transform = { function: 'parseQuantity', inputs: t.inputs, target: t.target, ...more }; };
  expect('info', 'syntax', /custom function/, (d, i) => { custom(i); });

  // What is not known is an error, wherever it is in a mapping file.
  const strange = (what, where, edit) => expect('error', 'syntax', new RegExp(`${where}"${what}" is not known here`), edit);
  strange('author', '^bmdl_eshop_fulfilment: ', d => { d.bmdl.author = 'x'; });
  strange('notMaped', '^map_package_item: ', (d, i) => { i.notMaped = []; });
  strange('since', 'schemas: ', (d, i) => { i.schemas[0].since = 1; });
  strange('optional', 'input "item": ', (d, i) => { i.inputs[0].optional = true; });
  strange('comment', '^op_quantity: ', (d, i) => { i.operations[1].comment = 'x'; });
  strange('exlude', 'map: ', (d, i) => { i.operations[0].map.exlude = []; });
  strange('note', 'field pair: ', (d, i) => { i.operations[0].map.fields[0].note = ''; });
  strange('onInvalid', '^op_quantity: ', (d, i) => { custom(i, { onInvalid: 'error' }); });
  strange('radix', 'toInteger: input ', (d, i) => { i.operations[1].transform.inputs.radix = { literal: 10 }; });
  strange('name', 'value: ', (d, i) => { i.operations[1].transform.inputs.value.name = 'x'; });
  strange('collect', 'value: ', (d, i) => { i.operations[1].transform.inputs.value.collect = {}; });
  strange('parallel', 'forEach: ', (d, i, m) => { m.operations[2].forEach.parallel = true; });
  strange('comment', '"businessContact": ', (d, i, m) => { m.operations[2].forEach.let[0].comment = 'x'; });
  strange('then', '^op_quantity: ', (d, i) => { i.operations[1].then = []; });
  strange('by', 'accepted: ', (d, i) => { i.operations[1].accepted = [{ check: 'limits', reason: 'x', by: 'me' }]; });
  expect('error', 'syntax', /is written in version 0\.3 of BMDL, and only 0\.1 and 0\.2 are known here/, d => { d.bmdl.bmdlVersion = '0.3'; });
  expect('error', 'syntax', /has no "bmdlVersion"/, d => { delete d.bmdl.bmdlVersion; });
  expect('error', 'syntax', /onInvalid: "ignore" is not known here\. It can be "error" or "missing", or a fixed value/, (d, i) => { i.operations[1].transform.onInvalid = 'ignore'; });
  expect('error', 'syntax', /onMultiple: "missing" is not known here\. It can be "error" or "first"$/, (d, i, m) => { m.operations[2].forEach.let[0].onMultiple = 'missing'; });
  expect('error', 'syntax', /onNoMatch: \{"literal":"x"\} is not known here/, (d, i, m) => { m.operations[2].forEach.let[0].onNoMatch = { literal: 'x' }; });
  clean('a fixed value where a value is invalid', (d, i) => { i.operations[1].transform.onInvalid = { literal: 0 }; });
  // One form for each value, and names that can be told apart.
  expect('error', 'syntax', /only one of "function" and "instruction" is possible/, (d, i) => { i.operations[1].transform.instruction = 'Parse it'; });
  expect('error', 'syntax', /only one of "literal" and "function" is possible/, (d, i) => { i.operations[1].transform.literal = 1; });
  expect('error', 'syntax', /"instruction" has no text/, (d, i) => { i.operations[1].transform = { instruction: ' ', target: ['el_t_quantity'] }; });
  expect('error', 'syntax', /a fixed value is a text, a number, true, false or null/, (d, i) => { i.operations[1].transform = { literal: { a: 1 }, target: ['el_t_quantity'] }; });
  expect('error', 'syntax', /two inputs are called "item"/, (d, i) => { i.inputs.push(structuredClone(i.inputs[0])); });
  expect('error', 'syntax', /the name "a\.b" contains a dot/, (d, i, m) => { m.inputs.push({ ...m.inputs[0], name: 'a.b' }); });
  // Dates.
  const date = m => customer(m).find(o => o.id === 'op_orders').forEach.operations.find(o => o.id === 'op_purchase_date').transform;
  clean('a pattern of a date', (d, i, m) => { date(m).pattern = 'YYYY.MM.DD HH:mm:ss'; });
  for (const pattern of ['dd/MM/yyyy', 'D MMM YYYY', 'YYYY-MM-DDT', '', 5]) expect('error', 'syntax', /a pattern has only the parts YYYY, MM, DD, HH, mm and ss/, (d, i, m) => { date(m).pattern = pattern; });

  // An input that can be missing, and calculations in FEEL. Both are of version 0.2.
  const missing = (d, m) => { d.bmdl.bmdlVersion = '0.2'; m.inputs[0].required = false; };
  expect('warning', 'compatibility', /^op_run_id: el_t_run_id: optional source, required target/, (d, i, m) => { missing(d, m); });
  expect('error', 'syntax', /input "batch": "required" must be true or false/, (d, i, m) => { d.bmdl.bmdlVersion = '0.2'; m.inputs[0].required = 'no'; });
  expect('warning', 'syntax', /has inputs that say if they can be missing \("required"\), so "bmdlVersion" has to be 0\.2/, (d, i, m) => { missing(d, m); d.bmdl.bmdlVersion = '0.1'; });
  clean('an input that is always there', (d, i, m) => { missing(d, m); m.inputs[0].required = true; });
  { const only = run((d, i, m) => { missing(d, m); m.operations = [{ id: 'op_if', if: { exists: { from: 'batch' } }, then: [m.operations[0]] }]; }); assert(!only.some(f => /optional source/.test(f.message)), JSON.stringify(only)); console.log('ok  nothing reported: an input that can be missing, after "exists"'); }
  expect('warning', 'compatibility', /map_package_item input item: "item" can be missing, but this input is always there/, (d, i, m) => { d.bmdl.bmdlVersion = '0.2'; d.bmdl.mappings.push({ ...structuredClone(i), id: 'map_other', inputs: [{ ...i.inputs[0], required: false }], operations: [{ id: 'op_other', use: { mapping: 'map_package_item', inputs: { item: { from: 'item' } } } }] }); });
  const fel = (i, d, text, inputs, language = 'feel') => { d.bmdl.bmdlVersion = '0.2'; i.operations[1].transform = { expression: { language, text }, inputs, target: ['el_t_quantity'] }; };
  const quantity = { from: 'item', path: ['el_s_quantity'] };
  expect('info', 'syntax', /the text of this expression is not checked, because there is no parser/, (d, i) => { d.feel = undefined; fel(i, d, 'number(quantity) * 2', { quantity }); });
  expect('warning', 'syntax', /has expressions \("expression"\), so "bmdlVersion" has to be 0\.2/, (d, i) => { fel(i, d, '1', {}); d.bmdl.bmdlVersion = '0.1'; });
  expect('error', 'syntax', /the language "jq" is not known here/, (d, i) => { fel(i, d, '.a', { quantity }, 'jq'); });
  expect('error', 'syntax', /"expression" needs a "language" and a "text"/, (d, i) => { fel(i, d, ' ', { quantity }); });
  for (const name of ['unit-price', '1st', 'for']) expect('error', 'syntax', /FEEL cannot read the name/, (d, i) => { fel(i, d, '1', { [name]: quantity }); });
  expect('error', 'syntax', /"all" has to be a simple value or a list of them, and not an object/, (d, i) => { fel(i, d, 'all', { all: { from: 'item' } }); });
  expect('error', 'syntax', /an expression gives one simple value, and this is a list/, (d, i, m) => { d.bmdl.bmdlVersion = '0.2'; m.operations[2] = { id: 'op_customers', transform: { expression: { language: 'feel', text: '[]' }, target: ['el_t_customers'] } }; });
  if (!feel) console.log('SKIPPED: the tests of the text of an expression. Run "npm install" in app first.');
  else {
    fel.kinds = { n: 'decimal', m: 'integer', s: 'string', b: 'boolean', d: 'date', t: 'time', dt: 'dateTime', xs: 'decimal', unknown: undefined };
    const problems = text => readFeel(feel, text, fel.kinds).filter(p => p.severity !== 'info').map(p => `${p.severity}: ${p.text}`);
    for (const text of [
      'n * m * (1 - 0.2)', 'sum(xs)', 'if b then "a" else s', 'string length(s) > 3', 'date and time(d, t).year', 'dt.time offset', 'd.weekday', 'xs[1]', 'xs[item > n]', 'for x in xs, y in [x] return y', // the last one is a list
      'sum(for x in xs return x * n)', 'some x in xs satisfies x > n', 'count(xs[item > 2]) = 0', 'n between 1 and m', 'n in (1, 2, > m)', 'm in [1..5]', 'n in (? > 3)', '{a: n, b: a + 1}.b', '[{a: 1}][a = 1][1].a', 'not(b)', 's = null', '-n ** 2',
      'n // the price\n+ m', '/* why */ n', 'd + duration("P1D")', '@"2026-12-30" < d', 'years and months duration(d, d).months', 'sort(xs, function(x, y) x < y)[1]', '{f: function(x: number) x + 1}.f(n)', 'round half up(number: n, scale: 2)', 's instance of string',
      'xs instance of list<number>', 'date(s).year', 'unknown.year', 'd.value', '{a: b, b: n}.a', 'includes((> 10), n)', 'during(n, [1..m])', '[1..n].start included', 'sum(for x in 1..3 return count(partial))', 'replace(s, "\\\\d", "")', 'substring(s, 1, 3) + "é€"',
    ]) assert.deepEqual(problems(text), text.startsWith('for ') ? ['error: the text makes a list, and not one simple value'] : [], text);
    for (const [text, ...wanted] of [
      ['n +', 'error: the text is not complete: something is missing at the end'],
      ['if b then n', 'error: the text is not complete: something is missing at the end'],
      ['n == 1', 'error: the text is not correct FEEL at character 4, near "= 1"'],
      ['n &&\n b', 'error: the text is not correct FEEL at line 1, character 3, near "&&\n b"'],
      ["n + 'a'", 'error: the text is not correct FEEL at character 5, near "\'a\'"'],
      ['1,5 * n', 'error: the text is not correct FEEL at character 2, near ",5 * n"'],
      ['> 10', 'error: the text makes a range, and not one simple value'],
      ['price * n', 'error: "price" is not an input'], ['n m', 'error: "n m" is not an input'], ['unit-price', 'error: "unit" is not an input', 'error: "price" is not an input'],
      ['sum(for x in xs return y)', 'error: "y" is not an input'], ['(for x in xs return x)[1] + x', 'error: "x" is not an input'], ['count(xs[a > 1])', 'error: "a" is not an input'], ['item', 'error: "item" is not an input'],
      ['today()', 'error: "today()" is not possible. Use the function "generate" for it, and read its value'], ['now ( ).year', 'error: "now()" is not possible. Use the function "generate" for it, and read its value'],
      ['(function(x) external { java: { class: "c" } })(n)', 'error: an "external" function is not possible, because it is outside the file'],
      ['totla(xs)', 'error: "totla" is not a function of FEEL'], ['n(1)', 'error: "n" is an input, so it cannot be used as a function'], ['{a: a}.a', 'error: "a" is not an input'], ['s.value', 'error: "s" has no part "value". Add what is meant as an input of its own'],
      ['a < 1..2', 'error: the text is not correct FEEL at character 6, near "..2"'], ['n..m', 'error: the text is not correct FEEL at character 2, near "..m"'], ['sum(xs', 'error: the text is not complete: something is missing at the end'],
      ...[['{a: {b: n}}...b', 12], ['n in (..5]', 7], ['n in [1..)', 10], ['s instance of range<number>', 28]].map(([t, at]) => [t, `warning: the text is not checked, because the part of FEEL at character ${at} cannot be read here`]), ['n?', 'error: "n?" is not an input'], ['? > 3', 'error: "?" is only possible in a test after "in", at character 1'],
      ['sum(xs.amount)', 'error: "xs" has no part "amount". Add what is meant as an input of its own'], ['d.hour', 'error: "d" has no part "hour"'], ['s instance of text', 'error: "text" is not a type of FEEL'],
      ['{a: n}', 'error: the text makes an object, and not one simple value'], ['([n, m])', 'error: the text makes a list, and not one simple value'], ['[1..5]', 'error: the text makes a range, and not one simple value'], ['function(x) x', 'error: the text makes a function, and not one simple value'],
    ]) assert.deepEqual(problems(text), wanted, text);
    assert.deepEqual(readFeel(feel, 'count(xs) * count', { count: 'integer', xs: 'decimal' }).map(p => p.text), ['"count" is an input, so it cannot be used as a function. Give the input another name']);
    assert.deepEqual(['unit-price', 'date', '2nd item', 'total', 'é'].map(feelName), ['unit_price', 'date_value', '_2nd_item', 'total', '_']);
    console.log('ok  the text of expressions');
    expect('error', 'syntax', /^op_quantity: el_t_quantity: "price" is not an input/, (d, i) => { fel(i, d, 'price', { quantity }); });
    expect('info', 'syntax', /^op_quantity: el_t_quantity: the text does not use "quantity"/, (d, i) => { fel(i, d, '1', { quantity }); });
    expect('error', 'syntax', /"quantity" has to be one value/, (d, i) => { fel(i, d, 'quantity', { quantity: [quantity, quantity] }); });
  }
  const collect = (more = {}) => (d, i, m) => { d.bmdl.bmdlVersion = '0.2'; m.operations[0] = { id: 'op_run_id', transform: { expression: { language: 'feel', text: 'string join(names)' }, inputs: { names: { from: 'batch', path: ['el_s_customers'], as: 'one', collect: { from: 'one', path: ['el_s_first_name'] }, ...more } }, target: ['el_t_run_id'] } }; };
  assert(!run(collect()).some(f => f.severity === 'error')); console.log('ok  one value from each item of a list');
  expect('error', 'reference', /el_gone cannot be reached here/, collect({ collect: { from: 'one', path: ['el_gone'] } }));
  expect('error', 'syntax', /value has no "as"/, collect({ as: undefined }));
  expect('error', 'syntax', /the name "batch" is already used here/, collect({ as: 'batch' }));
  expect('error', 'syntax', /"names" has to be a simple value or a list of them, and not an object/, collect({ collect: { from: 'one' } }));
  expect('info', 'syntax', /has an object that is not a definition of its own, so its fields are not checked/, d => { elem(d, 'el_s_first_name').type = { object: { elements: [] } }; });
  }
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
  assert.equal(run(accept('optionalToRequired', 'x')).filter(f => !unsaid(f)).length, 1); console.log('ok  an accepted warning is not also reported as a warning');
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
  clean('an answer in onNoMatch', (d, i) => { lines(i).let[0].onNoMatch = 'missing'; });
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
  const shaped = test => run(() => {}).filter(test).map(f => `${f.severity} ${f.message.split(':')[0]}`).sort(), shape = shaped(f => !unsaid(f));
  assert.deepEqual(shaped(unsaid), ['pick_lines', 'pick_quantity_kit', 'service_level', 'shipments', 'warehouses'].map(x => `info op_${x}`));
  assert.deepEqual(shape, ['carrier_scac', 'declared_value', 'handling_flags', 'manifest_id', 'shipment_id'].map(x => `info op_${x}`));
  console.log('ok  complex example reports only the values described in words');
  const manifest = d => d.bmdl.mappings[0], [picks, shipments] = [0, 1].map(n => d => manifest(d).let[n]);
  const shipment = d => manifest(d).operations[4].forEach, pick = d => shipment(d).operations[6].forEach;
  expect('error', 'reference', /^def_o_tier: anonymous but used 2 times/, d => { elem(d, 'el_o_city').type = { ref: { definition: 'def_o_tier' } }; });
  // What the checker does not know is said, never left out in silence.
  const customerOf = d => every(d).flatMap(u => u.definitions).find(x => x.type.object);
  expect('error', 'syntax', /object: "additional" is not known here/, d => { customerOf(d).type.object.additional = {}; });
  expect('error', 'syntax', /"since" is not known here/, d => { customerOf(d).type.object.elements[0].since = true; });
  expect('error', 'syntax', /the limit "multipleOf" is not known here/, d => { customerOf(d).constraints = [{ kind: 'multipleOf', value: 2 }]; });
  expect('error', 'syntax', /list: "contains" is not known here/, d => { every(d).flatMap(u => u.definitions).find(x => x.type.array).type.array.contains = true; });
  expect('error', 'syntax', /version 0.3 of UDM, and only 0.1 and 0.2 are known/, d => { every(d)[0].udmVersion = '0.3'; });
  // Dynamic entries: the fields of an object whose names nobody knows before.
  const entries = (name, value = { builtin: 'string' }, key = { builtin: 'string' }) => ({ id: `el_${name}`, key: { id: `el_${name}_key`, type: key }, value: { id: `el_${name}_value`, type: value, nullable: false } });
  const schemaWith = (d, id) => every(d).find(u => u.definitions.some(x => x.type.object?.elements.some(e => e.id === id)));
  const free = (d, make = x => x) => { const u = schemaWith(d, 'el_o_city'); u.udmVersion = '0.2'; const o = u.definitions.find(x => x.type.object?.elements.some(e => e.id === 'el_o_city')).type.object; o.entries = make(entries('o_more')) ?? o.entries; return o; };
  const known = run(() => {}).length;
  assert.equal(run(d => { free(d); }).filter(f => !/^el_o_\S* is not in this copy|is optional and not mapped/.test(f.message.replace(/^\S+: /, ''))).length, known); console.log('ok  dynamic entries beside fields');
  expect('warning', 'syntax', /has dynamic entries \("entries"\), so "udmVersion" has to be 0\.2/, d => { free(d); schemaWith(d, 'el_o_city').udmVersion = '0.1'; });
  expect('error', 'syntax', /dynamic entries: "key" is missing/, d => { free(d, e => { delete e.key; }); free(d, e => { delete e.key; return e; }); });
  expect('error', 'syntax', /dynamic entries: "value" has no "id"/, d => { free(d, e => { delete e.value.id; return e; }); });
  expect('error', 'syntax', /^el_o_more: dynamic entries: "entries" is not an object|"entries" is not an object/, d => { free(d, () => []); });
  expect('error', 'syntax', /^el_o_more_key: the name of a field is always a text/, d => { free(d, e => { e.key.type = { builtin: 'integer' }; return e; }); });
  expect('error', 'syntax', /^el_o_more_value: "nullable" must be true or false/, d => { free(d, e => { delete e.value.nullable; return e; }); });
  expect('error', 'syntax', /^el_o_more_value: has no type/, d => { free(d, e => { e.value.type = {}; return e; }); });
  expect('error', 'reference', /def_nowhere/, d => { free(d, e => { e.value.type = { ref: { definition: 'def_nowhere' } }; return e; }); });
  expect('error', 'syntax', /dynamic entries: "minimum" is not known here/, d => { free(d, e => ({ ...e, minimum: 1 })); });
  // A value of several kinds. The mappings with it are tested in the application.
  const several = (d, make = x => x) => { const u = every(d)[0]; u.udmVersion = '0.2'; const union = { kind: 'types', options: [{ id: 'opt_t_text', name: 'text', type: { builtin: 'string' } }, { id: 'opt_t_number', name: 'number', type: { builtin: 'decimal' } }] }; u.definitions.push({ id: 'def_t_union', name: 'Several', type: { union: make(union) ?? union } }); return u; };
  assert.equal(run(d => { several(d); }).length, known); console.log('ok  a value of several kinds');
  expect('warning', 'syntax', /has values of several kinds \("union"\), so "udmVersion" has to be 0\.2/, d => { several(d).udmVersion = '0.1'; });
  expect('error', 'syntax', /^def_t_union: several kinds: "options" has to be a list of at least two/, d => { several(d, u => { u.options.pop(); }); });
  expect('error', 'syntax', /^def_t_union: several kinds: an option has no "id"/, d => { several(d, u => { delete u.options[0].id; }); });
  expect('error', 'syntax', /^opt_t_text: has no name/, d => { several(d, u => { u.options[0].name = ' '; }); });
  expect('error', 'syntax', /^opt_t_text: has no type/, d => { several(d, u => { delete u.options[0].type; }); });
  expect('error', 'syntax', /duplicate id opt_t_text/, d => { several(d, u => { u.options[1].id = 'opt_t_text'; }); });
  expect('error', 'syntax', /a type of several kinds has to be a definition of its own/, d => { const u = several(d); u.definitions.push({ id: 'def_t_list', name: 'All', type: { array: { items: u.definitions.at(-1).type } } }); });
  expect('error', 'reference', /^opt_t_text: leads back to the same choice/, d => { several(d, u => { u.options[0].type = { ref: { definition: 'def_t_union' } }; }); });
  expect('error', 'syntax', /^def_t_union: several kinds: "allOf" is not known here/, d => { several(d, u => { u.kind = 'allOf'; }); });
  expect('warning', 'syntax', /^opt_t_number: cannot be told apart from opt_t_text/, d => { several(d, u => { u.options[0].type = { builtin: 'integer' }; }); });
  expect('warning', 'syntax', /^opt_t_number: the name "text" is used by two options/, d => { several(d, u => { u.options[1].name = 'text'; }); });
  expect('error', 'syntax', /^opt_t_text: "nullable" is not known here/, d => { several(d, u => { u.options[0].nullable = true; }); });
  expect('warning', 'syntax', /has entries of a list that can be null \("nullableItems"\), so "udmVersion" has to be 0\.2/, d => { const u = every(d).find(u => u.definitions.some(x => x.type.array)); u.udmVersion = '0.1'; u.definitions.find(x => x.type.array).type.array.nullableItems = true; });
  expect('error', 'syntax', /"nullableItems" must be true or false/, d => { every(d).flatMap(u => u.definitions).find(x => x.type.array).type.array.nullableItems = 'yes'; });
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
  expect('error', 'syntax', /^el_o_currency: role "header" is not known here/, d => { elem(d, 'el_o_currency').role = 'header'; });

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

  // The rules between fields have to be on the other side, too.
  const ruled = (d, on, make) => { pass(d); for (const p of on) { const o = every(d).flatMap(u => u.definitions.map(x => [u, x])).find(([, x]) => x.type.object?.elements.some(e => e.id === `el_${p}_invoices_order_customer_id`)); o[0].udmVersion = '0.2'; o[1].type.object.composition = make(n => `el_${p}_invoices_order_${n}`); } };
  const due = id => [{ kind: 'when', by: id('customer_id'), cases: [{ values: ['new'], elements: [id('payment_due')], required: [id('payment_due')] }] }], apart = id => [{ kind: 'when', by: id('customer_id'), only: [id('payment_due')], cases: [{ values: ['new'], elements: [id('payment_due')] }] }], either = id => [{ kind: 'anyOf', required: true, options: [[id('payment_due')], [id('order_discount')]] }];
  for (const [what, make, gap] of [['a field that depends on a value', due, /marked unchanged, but order: paymentDue is required if customerId is "new", and the source does not say this/], ['a field that must not be there in other cases', apart, /marked unchanged, but order: paymentDue must not be there unless customerId is "new", and the source does not say this/], ['"at least one of"', either, /marked unchanged, but the rule "at least one of orderDiscount, paymentDue" in order is not in the source/]]) {
    assert.deepEqual(run(d => ruled(d, ['e', 'p'], make)), passed, what);
    console.log(`ok  nothing more reported: passed on unchanged, both with ${what}`);
    expect('warning', 'compatibility', gap, d => ruled(d, ['p'], make));
  }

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
  clean('a generated date turned into text', (d, i) => { i.let = [...(i.let ?? []), { name: 'now', function: 'generate', what: 'currentDateTime' }]; generate()(d, i); i.operations[2].transform = { function: 'formatDate', inputs: { value: { from: 'now' } }, pattern: 'YYYY-MM-DD', target: currency }; });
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
    const doc = { udmVersion: '0.2', id: 'udm_small', version: '0.1', definitions: [object('def_a', 'a'), object('def_b', 'b')] };
    const type = d => ({ document: 'udm_small', definition: d });
    const copy = n => ({ id: `op_${n}`, map: { source: { from: 'in', path: [`a_${n}`] }, target: [`b_${n}`] } });
    const text = n => ({ id: `op_${n}`, transform: { literal: 'x', target: [`b_${n}`] } });
    const m = { id: 'map_small', schemas: [{ document: 'udm_small', version: '0.1' }], inputs: [{ name: 'in', type: type('def_a') }], output: type('def_b'), operations: [] };
    const [a, b] = doc.definitions.map(d => d.type.object);
    m.operations = edit({ a, b, doc, m, copy, text, isCard: { equals: [{ from: 'in', path: ['a_kind'] }, { literal: 'CARD' }] } }) ?? ['kind', 'card', 'iban', 'bic', 'note'].map(copy);
    for (const [o, id] of [[a, 'def_ka'], [b, 'def_kb']]) if (o.limits) { // "limits" puts constraints on the kind
      doc.definitions.push({ id, type: o.elements[0].type, constraints: o.limits }); o.elements[0].type = { ref: { definition: id } }; delete o.limits;
    }
    return check({ ...load('.'), udm: [doc], bmdls: [{ bmdlVersion: '0.1', id: 'bmdl_small', version: '0.1', mappings: [m] }] });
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
  gives('another kind of composition', ({ a }) => { a.composition.push({ kind: 'sequence' }); }, /^error: def_a: composition "sequence" is not known here/);
  gives('a source default is mentioned, not assumed', ({ a, b }) => { a.elements[4].default = ''; b.elements[4].required = true; }, /^warning: .*b_note: optional source, required target; the schema declares the default "", but this does not use it/);
  gives('the same without a default', ({ b }) => { b.elements[4].required = true; }, /^warning: .*b_note: optional source, required target/);
  gives('an empty target with a default', ({ b, copy, text }) => { b.elements[4].default = 'none'; return [copy('kind'), text('card')]; }, /b_note is optional and not mapped; the schema declares the default "none"/);
  gives('a default of the wrong type', ({ a }) => { a.elements[4].default = 5; }, /^error: a_note: default 5 does not fit its type/);
  gives('a type that is not in the schema', ({ doc }) => { doc.definitions.push({ id: 'def_x', name: 'X', type: { array: { items: { ref: { definition: 'def_gone' } } } } }); }, /^error: def_x: its type def_gone does not exist in this schema/);
  gives('a type nobody knows', ({ doc }) => { doc.definitions.push({ id: 'def_x', name: 'X', type: { builtin: 'strnig' } }); }, /^error: def_x: type "strnig" is not known here/);
  gives('no type', ({ doc }) => { doc.definitions.push({ id: 'def_x', name: 'X', type: { array: { items: {} } } }); }, /^error: def_x: has no type/);
  gives('an empty field name', ({ a }) => { a.elements[4].name = ' '; }, /^error: a_note: has no name/);
  gives('a field name used twice', ({ a }) => { a.elements[4].name = a.elements[0].name; }, /^warning: a_note: the name "kind" is used twice in this object/);
  gives('an attribute and an element with the same name', ({ a }) => { a.elements[4].name = a.elements[0].name; a.elements[4].role = 'attribute'; });
  gives('a definition name used twice', ({ doc }) => { doc.definitions[1].name = doc.definitions[0].name; }, /^warning: def_b: the name "def_a" is used by two definitions/);
  const limitsOf = (type, constraints) => ({ doc }) => { doc.definitions.push({ id: 'def_x', name: 'X', type, constraints }); };
  gives('more items needed than allowed', limitsOf({ array: { items: { builtin: 'string' }, minItems: 5, maxItems: 1 } }), /^error: def_x: needs at least 5 items but allows at most 1/);
  gives('a list with possible limits', limitsOf({ array: { items: { builtin: 'string' }, minItems: 1, maxItems: 1 } }));
  gives('a length that is not possible', limitsOf({ builtin: 'string' }, [{ kind: 'minLength', value: 3 }, { kind: 'maxLength', value: 2 }]), /^error: def_x: minLength 3 is more than maxLength 2/);
  gives('a default on a required field', ({ a }) => { a.elements[0].default = 'CARD'; }, /^info: a_kind: has a default that is never used/);

  // The status of an answer: ACK or NACK, from an HTTP status.
  folder = 'customer-integration';
  const reply = d => d.open('mappings/acknowledgement.bmdl.json').mappings[0].operations[0];
  assert(!run(() => {}).some(f => f.severity === 'error' || f.message.includes('part_e_customer_status') || f.message.includes('acknowledgement')));
  console.log('ok  nothing reported: ACK or NACK from the HTTP status');
  expect('warning', 'completeness', /^map_acknowledgement: el_e_customer_acknowledgement is required but filled only in some cases/, d => { delete reply(d).else; });
  expect('warning', 'completeness', /^call_eapi: part_e_customer_status has no mapping/, d => { delete call(d, 'call_eapi').fills; });
  expect('error', 'reference', /part_s_customer_status of call_sapi is not available here/, d => { call(d, 'call_eapi').fills[0].inputs.status = { call: 'call_sapi', part: 'part_s_customer_status' }; });
  expect('warning', 'completeness', /^part_e_customer_status: no schema is assigned yet/, d => { delete face(d, 'if_e_customer').status.schema; });
  expect('warning', 'completeness', /^part_p_customer_request: no schema is assigned yet/, d => { delete face(d, 'if_p_customer').messages[0].parts[1].schema; });
  expect('error', 'syntax', /^part_p_customer_request: the schema has no "definition"/, d => { delete face(d, 'if_p_customer').messages[0].parts[1].schema.definition; });
  // One wrong entry in the list of schemas is one error. Everything that does not depend on it is still checked.
  for (const [what, wrong] of [['a file that does not exist', { path: 'schemas/none.udm.json', version: '9' }], ['another version', { version: '9' }], ['no version', { version: undefined }]]) {
    const before = run(() => {}), got = run(d => { Object.assign(d.integration.schemas[3], wrong); }), text = l => l.map(f => f.message);
    assert.equal(got.filter(f => f.severity === 'error').length, 1, `${what}: ${JSON.stringify(got)}`);
    assert.deepEqual(text(before).filter(m => !text(got).includes(m)), [], what);
    assert(run(d => { Object.assign(d.integration.schemas[3], wrong); face(d, 'if_p_customer').messages[0].parts[1].schema.definition = 'def_gone'; }).some(f => /^part_p_customer_request: definition def_gone does not exist/.test(f.message)), what);
    console.log(`ok  one wrong schema entry does not hide other findings: ${what}`);
  }
  {
    const at = edit => run(edit).find(f => f.at.interface)?.at;
    assert.deepEqual(at(d => { face(d, 'if_p_customer').messages[0].parts[1].schema.definition = 'def_gone'; }), { interface: 'if_p_customer', part: 'part_p_customer_request', id: 'part_p_customer_request' });
    assert.deepEqual(at(d => { face(d, 'if_p_customer').messages.push({ kind: 'request' }); }), { interface: 'if_p_customer', id: 'if_p_customer' });
    assert.deepEqual(at(d => { delete face(d, 'if_e_customer').status.schema; }), { interface: 'if_e_customer', part: 'part_e_customer_status', id: 'part_e_customer_status' });
    console.log('ok  findings of the systems say which interface and part they are about');
  }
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
  for (const [v, t] of [['2026-12-24', 'date'], ['2024-02-29', 'date'], ['10:30', 'time'], ['10:30:00Z', 'time'], ['2026-12-24T10:30:00Z', 'dateTime']]) limited(v, t);
  for (const [v, t] of [['2026-13-99', 'date'], ['2026-02-29', 'date'], ['25:00', 'time'], ['2026-12-24', 'dateTime'], ['tomorrow', 'dateTime']]) limited(v, t, undefined, bad(`is not a valid ${t}`));
  limited('ABC', 'integer', undefined, /b_kind: string does not fit integer \[typeMismatch\]/);
  limited(1.5, 'float');
  gives('null into a field that allows it', ({ b, copy, text }) => { b.elements[0].nullable = true; return [{ id: 'op_kind', transform: { literal: null, target: ['b_kind'] } }, copy('note'), text('card')]; });
  gives('an accepted literal', ({ copy, text }) => [{ id: 'op_kind', accepted: [{ check: 'literalValue', reason: 'Billing allows it' }], transform: { literal: null, target: ['b_kind'] } }, copy('note'), text('card')], /^accepted: .*null is not allowed.*: Billing allows it/);
  const fallback = literal => ({ b, copy, text }) => { b.elements[0].type = { builtin: 'string' }; b.limits = [{ kind: 'enum', value: ['A'] }]; return [{ id: 'op_kind', transform: { function: 'default', inputs: { value: { from: 'in', path: ['a_note'] }, fallback: { literal } }, when: ['missing'], target: ['b_kind'] } }, copy('note'), text('card')]; };
  gives('a fallback outside the allowed values of the target', fallback('B'), bad('"B" is not one of A'), /^info: .*does not say which values/);
  gives('a fallback inside them', fallback('A'), /^info: .*does not say which values/);
  const compared = (test, literal, type, constraints) => ({ a, copy, text }) => {
    a.elements[0].type = { builtin: type }; a.limits = constraints;
    return [text('kind'), copy('note'), { id: 'op_if', if: { [test]: [{ from: 'in', path: ['a_kind'] }, { literal }] }, then: [text('card')], else: [text('iban'), text('bic')] }];
  };
  const addressTypes = [{ kind: 'enum', value: ['BILLING', 'DELIVERY'] }];
  gives('comparison with a value outside the allowed ones', compared('equals', 'billing', 'string', addressTypes), /^warning: op_if: comparison with "billing", which is not one of BILLING, DELIVERY \[literalValue\]/);
  gives('comparison with an allowed value', compared('equals', 'BILLING', 'string', addressTypes));
  gives('comparison with a date', compared('lessThan', '2026-12-24', 'dateTime'), /comparison with "2026-12-24", which is not a valid dateTime/);
  gives('comparison with a valid dateTime', compared('lessThan', '2026-12-24T00:00:00Z', 'dateTime'));

  folder = '.';
  // The small facts of UDM 0.2: they are read, and wrong ones are reported.
  {
    // Fields that depend on the value of another one. "a" is the source, "b" the target, both with the same rule.
    const pay = edit => {
      const el = (id, required, type = 'string', more = {}) => ({ id, name: id.slice(2), role: 'property', required, nullable: false, type: typeof type === 'string' ? { builtin: type } : type, ...more });
      const object = p => ({ id: `def_${p}`, name: `def_${p}`, type: { object: {
        elements: [el(`${p}_kind`, true, { ref: { definition: `def_${p}_kind` } }), el(`${p}_card`, false), el(`${p}_iban`, false), el(`${p}_bic`, false), el(`${p}_note`, false)],
        composition: [{ kind: 'when', by: `${p}_kind`, only: [`${p}_card`, `${p}_iban`, `${p}_bic`], cases: [{ values: ['card'], elements: [`${p}_card`], required: [`${p}_card`] }, { values: ['iban'], elements: [`${p}_iban`, `${p}_bic`], required: [`${p}_iban`] }] }],
      } } });
      const kindOf = p => ({ id: `def_${p}_kind`, name: `def_${p}_kind`, type: { builtin: 'string' }, constraints: [{ kind: 'enum', value: ['card', 'iban'] }] });
      const doc = { udmVersion: '0.2', id: 'udm_pay', version: '0.1', definitions: [object('a'), object('b'), kindOf('a'), kindOf('b')] };
      const type = d => ({ document: 'udm_pay', definition: d }), copy = n => ({ id: `op_${n}`, map: { source: { from: 'in', path: [`a_${n}`] }, target: [`b_${n}`] } });
      const text = (n, literal = 'x') => ({ id: `op_${n}_${literal}`, transform: { literal, target: [`b_${n}`] } }), is = (v, by = 'a_kind') => ({ equals: [{ from: 'in', path: [by] }, { literal: v }] });
      const m = { id: 'map_pay', schemas: [{ document: 'udm_pay', version: '0.1' }], inputs: [{ name: 'in', type: type('def_a') }], output: type('def_b'), operations: [] };
      const [a, b] = doc.definitions.map(d => d.type.object), limits = { a: doc.definitions[2].constraints[0], b: doc.definitions[3].constraints[0] };
      m.operations = edit({ a, b, doc, m, copy, text, is, el, limits, open: () => { doc.definitions[2].constraints = []; }, free: () => { delete a.composition; } }) ?? ['kind', 'card', 'iban', 'bic', 'note'].map(copy);
      return check({ ...load('.'), udm: [doc], bmdls: [{ bmdlVersion: '0.1', id: 'bmdl_pay', version: '0.1', mappings: [m] }] });
    };
    const cases = (what, edit, ...patterns) => {
      const got = pay(edit).map(f => `${f.severity}: ${f.message}`);
      assert(got.length === patterns.length && patterns.every(p => got.some(g => p.test(g))), `${what}: ${JSON.stringify(got, null, 1)}`);
      console.log(`ok  when/anyOf: ${what}`);
    };
    const noNote = /^info: .*b_note is optional and not mapped$/, noBic = /^info: .*b_bic is not mapped\. It is only there if b_kind is "iban"/;
    cases('all copied, with the same rule on both sides', () => {});
    cases('always a card, with its field', ({ text }) => [text('kind', 'card'), text('card'), text('note')]);
    cases('always a card, without its field', ({ text }) => [text('kind', 'card'), text('note')], /^warning: .*b_card: b_kind is always "card", so this field is required, but not mapped$/);
    cases('always a card, with a field of the other case', ({ text }) => [text('kind', 'card'), text('card'), text('iban'), text('note')], /^warning: .*b_iban: b_kind is always "card", so this field must not be there, but it can be filled$/);
    cases('always a card, from a field that is only there sometimes', ({ text, copy }) => [text('kind', 'card'), copy('card'), text('note')], /^warning: .*b_card: b_kind is always "card", so this field is required, but it can stay empty$/);
    cases('the value of each branch, with its fields', ({ text, is }) => [text('note'), { id: 'op_if', if: is('card'), then: [text('kind', 'card'), text('card')], else: [text('kind', 'iban'), text('iban'), text('bic')] }]);
    cases('a branch without its field', ({ text, is }) => [text('note'), { id: 'op_if', if: is('card'), then: [text('kind', 'card'), text('card')], else: [text('kind', 'iban'), text('bic')] }], /^warning: .*b_iban: if b_kind is "iban", this field is required, but not mapped$/);
    cases('a branch with the field of the other', ({ text, is }) => [text('note'), { id: 'op_if', if: is('card'), then: [text('kind', 'card'), text('iban', 'y')], else: [text('kind', 'iban'), text('iban'), text('bic')] }], /b_card: if b_kind is "card", this field is required, but not mapped/, /b_iban: if b_kind is "card", this field must not be there/);
    cases('the value copied, the fields by the same condition', ({ copy, text, is }) => [copy('kind'), text('note'), { id: 'op_if', if: is('card'), then: [text('card')], else: [text('iban'), text('bic')] }]);
    cases('a source without a rule', ({ free }) => { free(); }, /b_card: if b_kind is "card", this field is required, but it can stay empty/, /b_iban: if b_kind is "iban", this field is required, but it can stay empty/, /b_card: if b_kind is "iban", this field must not be there/, /b_iban, b_bic|b_iban: if b_kind is "card", this field must not be there/, /b_bic: if b_kind is "card", this field must not be there/);
    cases('a value that is not known', ({ m, copy, text }) => [{ id: 'op_kind', transform: { function: 'trim', inputs: { value: { from: 'in', path: ['a_note'] } }, target: ['b_kind'] } }, text('card'), text('note')],
      /^info: .*b_kind: it is not known which value it gets, so it is not certain which fields are needed/, /^warning: .*b_iban: if b_kind is "iban", this field is required, but not mapped\. It is not known if it can have this value/, /^warning: .*b_card: if b_kind is "iban", this field must not be there.*not known/, /custom function/, /not checked, type unknown/, noBic);
    cases('a case that the source never has', ({ limits, copy, text }) => { limits.a.value = ['card']; return [copy('kind'), text('card'), text('note')]; }, /^warning: def_a: when: a_kind never has the value "iban"/);
    cases('notMapped says why', ({ m, text }) => { m.notMapped = [{ target: ['b_card'], reason: 'not known yet' }]; return [text('kind', 'card'), text('note')]; });
    cases('the same rule in another order', ({ b }) => { b.composition[0].cases.reverse(); });
    cases('a source field that is only there in one case', ({ b, copy, text }) => { delete b.composition; b.elements = [b.elements[0], { ...b.elements[1], required: true }]; return [copy('kind'), copy('card')]; }, /^warning: .*b_card: optional source, required target \(the source is only there if a_kind is "card"\)/);
    cases('the same field, read in its case', ({ b, copy, text, is }) => { delete b.composition; b.elements = [b.elements[0], { ...b.elements[1], required: true }]; return [copy('kind'), { id: 'op_if', if: is('card'), then: [copy('card')], else: [text('card')] }]; });
    // The rule itself.
    const bad = (what, edit, pattern) => { const got = pay(x => { edit(x.b.composition[0], x); }).map(f => `${f.severity}: ${f.message}`); assert(got.some(g => pattern.test(g)), `${what}: ${JSON.stringify(got)}`); console.log(`ok  when/anyOf, a wrong rule: ${what}`); };
    bad('no field that decides', c => { delete c.by; }, /^error: def_b: when: "by" is missing/);
    bad('a field that is not there', c => { c.by = 'b_other'; }, /^error: def_b: when: b_other is not an element of this object/);
    bad('an object cannot decide', (c, { b }) => { b.elements[0].type = { array: { items: { builtin: 'string' } } }; }, /^error: def_b: when: b_kind is not a simple value/);
    bad('one value twice', c => { c.cases[1].values = ['card']; }, /^error: def_b: when: the value "card" is in more than one case/);
    bad('a value that is never there', c => { c.cases[1].values = ['cash']; }, /^warning: def_b: when: b_kind never has the value "cash"/);
    bad('no values', c => { c.cases[1].values = []; }, /^error: def_b: when: a case has no list of "values"/);
    bad('an unknown field in a case', c => { c.cases[1].elements = ['b_cash']; }, /^error: def_b: when: b_cash is not an element/);
    bad('always required, and only there sometimes', (c, { b }) => { b.elements[1].required = true; }, /^error: def_b: when: b_card is only there for some values/);
    bad('required where it is not there', c => { c.cases[1].required = ['b_card']; }, /^error: def_b: when: b_card is not there for "iban"/);
    bad('a kind that does not exist', c => { c.cases[1].options = { b_note: 'opt_x' }; }, /^error: def_b: when: opt_x is not a kind of b_note/);
    bad('an unknown word', c => { c.cases[1].values = ['iban']; c.cases[1].pattern = 'x'; }, /^error: def_b: when: "pattern" is not known here/);
    bad('it decides about itself', c => { c.cases[1].elements = ['b_kind']; }, /^error: def_b: when: b_kind decides, so it cannot depend on itself/);
    bad('in a oneOf too', (c, { b }) => { b.composition.push({ kind: 'oneOf', required: false, options: [['b_card'], ['b_note']] }); }, /^error: def_b: when: b_card is also in a "oneOf"/);
    bad('an older format', (c, { doc }) => { doc.udmVersion = '0.1'; }, /has fields that depend on a value \("when"\), so "udmVersion" has to be 0\.2/);
    bad('limited to its cases, but in none', c => { c.only.push('b_note'); }, /^error: def_b: when: b_note is in "only", but in the "elements" of no case/);
    bad('a limit that is no list', c => { c.only = 'b_card'; }, /^error: def_b: when: "only" is not a list/);
    // Without "only", a case says which fields it describes. The others are not forbidden, and the checker does not say so.
    const open = more => x => { for (const o of [x.a, x.b]) delete o.composition[0].only; return more(x); };
    cases('described cases: all copied', open(() => {}));
    cases('described cases: a field of the other case is allowed', open(({ text }) => [text('kind', 'card'), text('card'), text('iban'), text('note')]), /^info: .*b_iban: b_kind is always "card", so the schema allows this field, but does not describe it$/);
    cases('described cases: what is required is still required', open(({ text }) => [text('kind', 'card'), text('iban'), text('note')]), /^warning: .*b_card: b_kind is always "card", so this field is required, but not mapped$/, /^info: .*b_iban: .*allows this field/);
    cases('described cases: a required field that is described only for some values', open(({ b, text }) => { b.elements[1].required = true; b.composition[0].cases[1].required.push('b_card'); return [text('kind', 'iban'), text('card'), text('iban'), text('bic'), text('note')]; }), /^info: .*b_card: b_kind is always "iban", so the schema allows this field/);
    cases('described cases: the field that decides is not mapped', open(({ b, text }) => { b.elements[0].required = false; return [text('card'), text('iban'), text('bic'), text('note')]; }), /^info: .*b_kind is optional and not mapped/);
    cases('only in its case: the field that decides is not mapped', ({ b, text }) => { b.elements[0].required = false; return [text('card'), text('iban'), text('bic'), text('note')]; }, /^warning: .*only there for some values of b_kind, which is not mapped/, /^info: .*b_kind is optional and not mapped/);
    cases('described cases: a source that says no more than this', open(({ b, copy, text, is }) => { delete b.composition; b.elements = [b.elements[0], { ...b.elements[1], required: true }]; return [copy('kind'), { id: 'op_if', if: is('iban'), then: [copy('card')], else: [text('card')] }]; }), /^warning: .*b_card: optional source, required target \(the source is only described if a_kind is "card"\)/);
    cases('a value of no case: nothing is required, and what is limited to its cases must not be there', ({ limits, text }) => { limits.b.value.push('cash'); return [text('kind', 'cash'), text('note'), text('card')]; }, /^warning: .*b_card: b_kind is always "cash", so this field must not be there/);
    cases('described cases: a value of no case', open(({ limits, text }) => { limits.b.value.push('cash'); return [text('kind', 'cash'), text('note')]; }));
    // Only required, but always allowed: "if the country is US, the state is required".
    const state = more => x => { x.b.composition = [{ kind: 'when', by: 'b_kind', cases: [{ values: ['card'], required: ['b_note'] }] }]; return more(x); };
    cases('a field that is only required in one case', state(({ copy, text }) => [copy('kind'), text('card'), text('iban'), text('bic')]), /^warning: .*b_note: if b_kind is "card", this field is required, but not mapped/);
    cases('the same, in the case that does not need it', state(({ text }) => [text('kind', 'iban'), text('card'), text('iban'), text('bic')]), noNote);
    // The kind of a value.
    const event = more => x => {
      const kinds = p => ({ id: `def_${p}_value`, name: `${p}_value`, type: { union: { kind: 'oneOf', options: [{ id: `opt_${p}_text`, name: 'text', type: { builtin: 'string' } }, { id: `opt_${p}_number`, name: 'number', type: { builtin: 'integer' } }] } } });
      x.doc.definitions.push(kinds('a'), kinds('b'));
      for (const [o, p] of [[x.a, 'a'], [x.b, 'b']]) { o.elements = [o.elements[0], x.el(`${p}_value`, true, { ref: { definition: `def_${p}_value` } })]; o.composition = [{ kind: 'when', by: `${p}_kind`, cases: [{ values: ['card'], options: { [`${p}_value`]: `opt_${p}_text` } }, { values: ['iban'], options: { [`${p}_value`]: `opt_${p}_number` } }] }]; }
      return more(x);
    };
    const value = (o, literal) => ({ id: `op_value_${o}`, transform: { literal, target: ['b_value', `opt_b_${o}`] } });
    cases('the kind of the value fits', event(({ text }) => [text('kind', 'card'), value('text', 'x')]));
    cases('the kind of the value is another one', event(({ text }) => [text('kind', 'card'), value('number', 1)]), /^error: .*b_value: b_kind is always "card", so \(as number\) is filled, but the schema wants \(as text\)/);
    cases('the kind of the value by its branch', event(({ copy, is }) => [copy('kind'), { id: 'op_if', if: is('card'), then: [value('text', 'x')], else: [value('number', 1)] }]));
    // At least one of several. More than one is right, too.
    const any = more => x => { for (const [o, p] of [[x.a, 'a'], [x.b, 'b']]) o.composition = [{ kind: 'anyOf', required: true, options: [[`${p}_card`], [`${p}_iban`, `${p}_bic`]] }]; return more(x); };
    const least = t => new RegExp(`^warning: .*at least one is required but ${t}: b_card or b_iban \\+ b_bic`);
    cases('at least one: all copied from the same rule', any(() => {}));
    cases('at least one: both', any(({ copy, text }) => [copy('kind'), text('card'), text('iban'), text('bic'), text('note')]));
    cases('at least one: none', any(({ copy, text }) => [copy('kind'), text('note')]), least('not mapped'), /b_card is optional/, /b_iban is optional/, /b_bic is optional/);
    cases('at least one: only a part of an option', any(({ copy, text }) => [copy('kind'), text('note'), text('iban')]), least('not mapped|filled only in some cases'), /b_card is optional/, /b_bic is optional/);
    cases('at least one: from a source without the rule', any(({ a }) => { delete a.composition; }), least('filled only in some cases'));
    cases('at least one: one in each branch', any(({ copy, text, is }) => [copy('kind'), text('note'), { id: 'op_if', if: is('card'), then: [text('card')], else: [text('iban'), text('bic')] }]));
    bad('at least one of nothing else', (c, { b }) => { b.composition = [{ kind: 'anyOf', required: true, options: [['b_card']] }]; }, /^error: def_b: anyOf needs at least two options/);
    bad('at least one, not required', (c, { b }) => { b.composition = [{ kind: 'anyOf', required: false, options: [['b_card'], ['b_iban']] }]; }, /^warning: def_b: anyOf: with "required": false/);
  }

  const facts = (d, more = {}, constraints) => { const u = every(d)[0]; u.udmVersion = '0.2'; Object.assign(elem(d, 'el_s_first_name'), more); if (constraints) u.definitions.push({ id: 'def_t_fact', name: 'Fact', type: { builtin: 'decimal' }, constraints }); return u; };
  clean('examples and "deprecated" of a field', d => { facts(d, { examples: ['Ann', 5, null], deprecated: false }).definitions[0].description = 'A batch'; });
  clean('"readOnly", if nobody knows in which message the mapping is used', d => { facts(d, { access: 'readOnly' }); });
  clean('exact limits of a number', d => { facts(d, {}, [{ kind: 'exclusiveMinimum', value: 0 }, { kind: 'exclusiveMaximum', value: 1000 }, { kind: 'fractionDigits', value: 2 }, { kind: 'totalDigits', value: 5 }]); });
  clean('a format of any name', d => { facts(d, {}, [{ kind: 'format', value: 'x-acme-number' }]); });
  for (const [what, edit] of [['"examples" of a field', d => facts(d, { examples: [] })], ['the limit "format"', d => facts(d, {}, [{ kind: 'format', value: 'uuid' }])], ['a description of a definition', d => { const u = facts(d); u.definitions[0].description = 'x'; return u; }]]) expect('warning', 'syntax', new RegExp(`has ${what}, so "udmVersion" has to be 0\\.2`), d => { edit(d).udmVersion = '0.1'; });
  expect('error', 'syntax', /"deprecated" must be true or false/, d => { facts(d, { deprecated: 'yes' }); });
  expect('error', 'syntax', /"access" must be "readOnly" or "writeOnly"/, d => { facts(d, { access: 'both' }); });
  expect('error', 'syntax', /"examples" must be a list of values/, d => { facts(d, { examples: 'Ann' }); });
  expect('info', 'syntax', /is sensitive and has examples/, d => { facts(d, { sensitive: true, examples: ['Ann'] }); });
  expect('error', 'syntax', /description is not text/, d => { facts(d).definitions[0].description = 5; });
  for (const c of [[{ kind: 'exclusiveMinimum', value: 5 }, { kind: 'maximum', value: 5 }], [{ kind: 'minimum', value: 5 }, { kind: 'exclusiveMaximum', value: 5 }], [{ kind: 'exclusiveMinimum', value: 5 }, { kind: 'exclusiveMaximum', value: 4 }]]) expect('error', 'syntax', /allow nothing/, d => { facts(d, {}, c); });
  expect('error', 'syntax', /fractionDigits must be a whole number, 0 or more/, d => { facts(d, {}, [{ kind: 'fractionDigits', value: 1.5 }]); });
  expect('error', 'syntax', /totalDigits must be a whole number, 1 or more/, d => { facts(d, {}, [{ kind: 'totalDigits', value: 0 }]); });
  expect('error', 'syntax', /format must be a text/, d => { facts(d, {}, [{ kind: 'format', value: 5 }]); });
  expect('warning', 'syntax', /"totalDigits" has no effect on this type/, d => { facts(d, {}, [{ kind: 'totalDigits', value: 3 }]).definitions.at(-1).type = { builtin: 'string' }; });

  // Literals and the exact limits. 0.1 + 0.2 and 19.99 / 0.01 are not exact in a computer, so the digits are counted as they are written.
  limited(5, 'decimal', [{ kind: 'exclusiveMaximum', value: 5 }], bad('5 is not less than 5'));
  limited(4.999, 'decimal', [{ kind: 'exclusiveMaximum', value: 5 }]);
  limited(0, 'decimal', [{ kind: 'exclusiveMinimum', value: 0 }], bad('0 is not more than 0'));
  for (const v of [19.99, 0.07, 1.1, 1e-2, 1e21, -5.35]) limited(v, 'decimal', [{ kind: 'fractionDigits', value: 2 }]);
  for (const v of [0.001, 1e-7, 19.999]) limited(v, 'decimal', [{ kind: 'fractionDigits', value: 2 }], bad('has more than 2 digits after the point'));
  limited(12345.6, 'decimal', [{ kind: 'totalDigits', value: 6 }, { kind: 'fractionDigits', value: 2 }]);
  limited(1234567, 'decimal', [{ kind: 'totalDigits', value: 6 }], bad('has more than 6 digits'));

  // ---- the limits of the source and of the target ----
  // "kind" gets a type and limits on both sides. "how" is what is done with it.
  const between = (what, [st, sc], [tt, tc], patterns, how, more) => gives(`limits: ${what}`, ({ a, b, m, copy, text, ...x }) => {
    a.elements[0].type = typeof st === 'string' ? { builtin: st } : st; b.elements[0].type = typeof tt === 'string' ? { builtin: tt } : tt;
    const list = o => Object.entries(o ?? {}).map(([kind, value]) => ({ kind, value }));
    a.limits = list(sc); b.limits = list(tc); more?.({ a, b, m, ...x });
    return [{ id: 'op_kind', ...how ? { transform: { ...how, target: ['b_kind'] } } : { map: { source: { from: 'in', path: ['a_kind'] }, target: ['b_kind'] } } }, copy('note'), text('card')];
  }, ...patterns);
  const may = text => new RegExp(`^warning: op_kind: b_kind: may not fit: .*${text}.* \\[limits\\]$`), never = text => new RegExp(`^error: op_kind: b_kind: can never fit: .*${text}`), asked = text => new RegExp(`^info: op_kind: b_kind: the source does not say .*${text}`);
  const S = 'string', D = 'decimal', N = 'integer', value = { from: 'in', path: ['a_kind'] };
  between('50 characters into 35', [S, { maxLength: 50 }], [S, { maxLength: 35 }], [may('up to 50 characters, and the target allows at most 35')]);
  between('35 characters into 50', [S, { maxLength: 35 }], [S, { maxLength: 50 }], []);
  between('no limit into 35', [S], [S, { maxLength: 35 }], [asked('how long it can be')]);
  between('always too long', [S, { minLength: 40 }], [S, { maxLength: 35 }], [never('40 characters')]);
  between('always too short', [S, { maxLength: 2 }], [S, { minLength: 3 }], [never('only 2 characters')]);
  between('some values are not allowed', [S, { enum: ['A', 'B', 'C'] }], [S, { enum: ['A', 'B'] }], [may('it can be "C"')]);
  between('all values are allowed', [S, { enum: ['A'] }], [S, { enum: ['A', 'B'] }], []);
  between('no value is allowed', [S, { enum: ['X', 'Y'] }], [S, { enum: ['A', 'B'] }], [never('it can be "X", "Y"')]);
  between('values that are longer', [S, { enum: ['A', 'LONG'] }], [S, { maxLength: 2 }], [may('"LONG", which is longer than 2')]);
  between('a value that the source cannot have is not counted', [S, { enum: ['A', 'LONG'], maxLength: 2 }], [S, { maxLength: 2 }], []);
  between('any text into a list of values', [S], [S, { enum: ['A', 'B'] }], [asked('which values')]);
  between('no value of the target is possible', [S, { maxLength: 1 }], [S, { enum: ['AB', 'CD'] }], [never('none of the values')]);
  between('inclusive into exclusive', [D, { minimum: 0 }], [D, { exclusiveMinimum: 0 }], [may('as small as 0, and the target has to be more than 0')]);
  between('exclusive into inclusive', [D, { exclusiveMinimum: 0 }], [D, { minimum: 0 }], []);
  between('more than 0 and at least 1 are the same for whole numbers', [N, { exclusiveMinimum: 0 }], [N, { minimum: 1 }], []);
  between('they are not the same for other numbers', [D, { exclusiveMinimum: 0 }], [D, { minimum: 1 }], [may('almost 0')]);
  between('ranges that do not meet', [D, { minimum: 10 }], [D, { exclusiveMaximum: 10 }], [never('has to be less than 10')]);
  between('three digits into two', [D, { fractionDigits: 3 }], [D, { fractionDigits: 2 }], [may('3 digits after the point, and the target allows 2')]);
  between('a whole number has no digits after the point', [N], [D, { fractionDigits: 2 }], []);
  between('unknown digits', [D], [D, { fractionDigits: 2 }], [asked('how many digits it has after the point')]);
  between('totalDigits is not a range', [D, { totalDigits: 8, fractionDigits: 2 }], [D, { totalDigits: 6, fractionDigits: 2 }], [may('8 digits in all, and the target allows 6')]);
  between('a range and digits after the point give all digits', [D, { minimum: 0, maximum: 999.99, fractionDigits: 2 }], [D, { totalDigits: 5 }], []);
  between('totalDigits also limits the size', [D, { totalDigits: 3 }], [D, { exclusiveMaximum: 1000 }], []);
  between('the same pattern', [S, { pattern: '[A-Z]+' }], [S, { pattern: '[A-Z]+' }], []);
  between('another pattern is not judged', [S, { pattern: '[A-B]+' }], [S, { pattern: '[A-Z]+' }], [asked('if it fits the pattern')]);
  between('another format is not judged', [S, { format: 'uri' }], [S, { format: 'uuid' }], [asked('has the format "uuid", because the source says "uri"')]);
  between('two entries into a list with one', [{ array: { items: { builtin: S }, minItems: 2 } }, {}], [{ array: { items: { builtin: S }, maxItems: 1 } }, {}], [never('2 entries')]);
  between('the same entry twice', [{ array: { items: { builtin: S } } }, {}], [{ array: { items: { builtin: S }, uniqueItems: true } }, {}], [asked('in the list twice')]);
  between('a list with entries that are too long', [{ array: { items: { ref: { definition: 'def_x1' } } } }, {}], [{ array: { items: { ref: { definition: 'def_x2' } } } }, {}], [may('in the list, it can have')], undefined, ({ doc }) => { doc.definitions.push(...[[1, 40], [2, 30]].map(([n, v]) => ({ id: `def_x${n}`, name: `X${n}`, type: { builtin: S }, constraints: [{ kind: 'minLength', value: v }, ...n === 2 ? [{ kind: 'maxLength', value: v }] : []] }))); });
  // What a transformation gives is only assumed if it is certain.
  between('text put together', [S, { maxLength: 30 }], [S, { maxLength: 35 }], [may('up to 36 characters')], { function: 'concat', inputs: { values: [value, { literal: '-SUFF' }, { literal: '!' }] } });
  between('text put together that fits', [S, { maxLength: 30 }], [S, { maxLength: 35 }], [], { function: 'concat', inputs: { values: [value, { literal: '-SUF' }] } });
  between('text put together from something without a limit', [S], [S, { maxLength: 35 }], [asked('how long')], { function: 'concat', inputs: { values: [value, { literal: '-SUFFIX' }] } });
  between('a whole number as text', [N, { minimum: 0, maximum: 99999 }], [S, { maxLength: 4 }], [may('up to 5 characters')], { function: 'toString', inputs: { value } });
  between('a product', [D, { minimum: 0, maximum: 1.1, fractionDigits: 1 }], [D, { maximum: 0.11, fractionDigits: 2 }], [], { function: 'multiply', inputs: { values: [value, { literal: 0.1 }] } });
  between('a product with too many digits', [D, { fractionDigits: 2 }], [D, { fractionDigits: 2 }], [may('4 digits after the point')], { function: 'multiply', inputs: { values: [value, { literal: 0.19 }] } });
  // Calculated with the digits as they are written, also below zero and at the ends.
  between('below zero, the same end', [D, { exclusiveMinimum: -5.1 }], [D, { minimum: -5.1 }], []);
  between('below zero, one end is not allowed', [D, { minimum: -5.1 }], [D, { exclusiveMinimum: -5.1 }], [may('')]);
  between('zero is below "more than 0"', [D, { minimum: 0, maximum: 0 }], [D, { exclusiveMinimum: 0 }], [never('')]);
  between('large numbers', [D, { maximum: 1e21 }], [D, { maximum: 999999999999999 }], [may('')]);
  between('a lookup is not known', [S, { maxLength: 50 }], [S, { maxLength: 35 }], [/custom function "acme"/, /not checked, type unknown/], { function: 'acme', inputs: { value } });
  between('words are not known', [S, { maxLength: 50 }], [S, { maxLength: 35 }], [/not checked, type unknown/], { instruction: 'Cut it.', inputs: { value } });
  gives('limits: an accepted warning', ({ a, b, copy, text }) => { a.limits = [{ kind: 'maxLength', value: 50 }]; b.limits = [{ kind: 'maxLength', value: 35 }]; return [{ ...copy('kind'), accepted: [{ check: 'limits', reason: 'Codes have 8 characters' }] }, copy('note'), text('card')]; }, /^accepted: .*up to 50 characters.*: Codes have 8 characters/);

  // "readOnly" and "writeOnly" depend on the message. Without an integration, nobody knows which one it is.
  const needed = (id, access) => d => { Object.assign(elem(d, id), { access }); every(d).find(u => u.definitions.some(x => x.type.object?.elements.some(e => e.id === id))).udmVersion = '0.2'; };
  clean('"readOnly" in the target, without an integration', needed('el_t_currency', 'readOnly'));
  expect('info', 'compatibility', /^op_currency: el_t_currency: is deprecated/, d => { facts(d); elem(d, 'el_t_currency').deprecated = true; every(d)[1].udmVersion = '0.2'; });
  // The billing request is filled from the customer of another request.
  folder = 'customer-integration';
  const street = 'el_billing_street', read = 'el_s_customer_addresses_street', requests = d => d.integration.systems.flatMap(s => s.interfaces ?? []);
  const kindOf = (d, id, kind) => { requests(d).find(i => i.id === id).messages[0].kind = kind; };
  expect('warning', 'compatibility', /^op_street: el_billing_street: is only for responses \("readOnly"\), and this is a request \[access\]/, needed(street, 'readOnly'));
  expect('warning', 'compatibility', /^op_street: reads billingAddress\/el_s_customer_addresses_street, which is only for responses \("readOnly"\), and "billingAddress" is from a request \[access\]/, needed(read, 'readOnly'));
  for (const [what, id, access] of [['"writeOnly" in a request', street, 'writeOnly'], ['"writeOnly" from a request', read, 'writeOnly']]) { assert(!run(needed(id, access)).some(f => /writeOnly/.test(f.message)), what); console.log(`ok  nothing reported: ${what}`); }
  assert(run(d => { needed(street, 'writeOnly')(d); kindOf(d, 'if_billing', 'response'); }).some(f => /is only for requests \("writeOnly"\), and this is a response \[access\]/.test(f.message)));
  assert(!run(d => { needed(street, 'readOnly')(d); requests(d).find(i => i.id === 'if_billing').messages[0].kind = 'other'; }).some(f => /readOnly/.test(f.message)));
  console.log('ok  the same field in a response, and in a message of an unknown kind');
  // A required field that only responses have is not expected in a request.
  const missing = run(needed('el_billing_firstname', 'readOnly')).filter(f => f.message.includes('el_billing_firstname'));
  assert.deepEqual(missing.map(f => `${f.severity} ${f.message.split(': ')[1]}`), ['info el_billing_firstname is required, but only for responses, so it is not expected here']);
  console.log('ok  a required field that only responses have is not missing in a request');
  folder = '.';

  // Values described in words that fill an object, and the progress counts.
  const customerObject = how => ({ b, doc, copy, text }) => {
    b.elements[4] = { ...b.elements[4], required: true, type: { ref: { definition: 'def_c' } } };
    doc.definitions.push({ id: 'def_c', type: { object: { elements: [{ id: 'c_name', name: 'name', role: 'property', required: true, nullable: false, type: { builtin: 'string' } }] } } });
    return [copy('kind'), text('card'), { id: 'op_c', transform: { ...how, target: ['b_note'] } }];
  };
  const vague = /^info: op_c: b_note: described, not verifiable$/;
  gives('an object described in words', customerObject({ instruction: 'Transform the customer.' }), vague);
  gives('an object from an expression', customerObject({ expression: { language: 'feel', text: '1' } }), /^warning: .*"bmdlVersion" has to be 0\.2/, /an expression gives one simple value, and this is an object/, /c_name is required but not mapped/, ...feel ? [] : [/there is no parser/]);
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
