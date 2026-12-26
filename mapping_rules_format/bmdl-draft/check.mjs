// Checks the BMDL draft without interpreting it: no payload is read or mapped.
// Run: node check.mjs [folder]   report on one example, by default the one in this folder
//      node check.mjs [folder] --examples   the same, without files that are not in example-files.json
//      node check.mjs --test     check all examples and confirm that each agreed rule is reported
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { check, open, states } from './check-core.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// The tests only see the examples of this project. Somebody can have more files in the same folders.
const testing = process.argv.includes('--test'), only = testing || process.argv.includes('--examples'), examples = path.resolve(here, '..'), listed = JSON.parse(fs.readFileSync(path.join(examples, 'example-files.json'), 'utf8'));
const ours = (f, folder = false) => { if (!only) return true; const at = path.relative(examples, f).split(path.sep).join('/'); return folder ? listed.some(l => l.startsWith(`${at}/`)) : !/\.(json|xml)$/.test(f) || listed.includes(at); };
const load = (folder = '.') => open(path.resolve(here, folder).split(path.sep).join('/'), {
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
  clean('links of an import with a known reading', linked({ ...links, sourceVersion: '0.2', import: { reading: 3 } }));
  for (const reading of [undefined, 0, 5, '3']) expect('warning', 'reference', /was made by another version of the import, which is not known here/, linked({ ...links, sourceVersion: '0.2', import: { reading } }));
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
  // What the checker does not know is said, never left out in silence.
  const customerOf = d => every(d).flatMap(u => u.definitions).find(x => x.type.object);
  expect('info', 'syntax', /object: "additional" is not known here/, d => { customerOf(d).type.object.additional = {}; });
  expect('info', 'syntax', /"deprecated" is not known here/, d => { customerOf(d).type.object.elements[0].deprecated = true; });
  expect('info', 'syntax', /the limit "multipleOf" is not known here/, d => { customerOf(d).constraints = [{ kind: 'multipleOf', value: 2 }]; });
  expect('info', 'syntax', /list: "uniqueItems" is not known here/, d => { every(d).flatMap(u => u.definitions).find(x => x.type.array).type.array.uniqueItems = true; });
  expect('warning', 'syntax', /version 0.3 of UDM, and only 0.1 and 0.2 are known/, d => { every(d)[0].udmVersion = '0.3'; });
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
  expect('info', 'syntax', /dynamic entries: "minimum" is not known here/, d => { free(d, e => ({ ...e, minimum: 1 })); });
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
  expect('warning', 'syntax', /^def_t_union: several kinds: "allOf" is not known here/, d => { several(d, u => { u.kind = 'allOf'; }); });
  expect('warning', 'syntax', /^opt_t_number: cannot be told apart from opt_t_text/, d => { several(d, u => { u.options[0].type = { builtin: 'integer' }; }); });
  expect('warning', 'syntax', /^opt_t_number: the name "text" is used by two options/, d => { several(d, u => { u.options[1].name = 'text'; }); });
  expect('info', 'syntax', /^opt_t_text: "nullable" is not known here/, d => { several(d, u => { u.options[0].nullable = true; }); });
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
  gives('a type that is not in the schema', ({ doc }) => { doc.definitions.push({ id: 'def_x', name: 'X', type: { array: { items: { ref: { definition: 'def_gone' } } } } }); }, /^error: def_x: its type def_gone does not exist in this schema/);
  gives('a type nobody knows', ({ doc }) => { doc.definitions.push({ id: 'def_x', name: 'X', type: { builtin: 'strnig' } }); }, /^warning: def_x: type "strnig" is not known/);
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
