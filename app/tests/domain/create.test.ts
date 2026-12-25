import { describe, expect, test } from 'vitest';
import type { Change, FileEdit } from '../../src/domain/change';
import { foldersOf, newIntegration, newMapping, newSchema, type NewMapping } from '../../src/domain/create';
import { connect, withText } from '../../src/domain/edit';
import type { BmdlDocument, IntegrationDocument } from '../../src/domain/formats';
import { assignmentKey, type Of } from '../../src/domain/integration';
import { IntegrationEditor } from '../../src/domain/integrationEdit';
import { checkSchema } from '../../src/domain/schema';
import { SchemaEditor } from '../../src/domain/schemaEdit';
import { checkUnit, mappingsOf, openProject, type Project } from '../../src/domain/project';
import { frozenExamples } from './examples';

const examples = frozenExamples(), CUSTOMER = 'bmdl-draft/customer-integration/integration.json', SCHEMAS = 'bmdl-draft/customer-integration/schemas/';
const done = (c: Change): FileEdit => { if ('refused' in c) throw new Error(c.refused); return c.edit; };
const refused = (c: Change) => 'refused' in c ? c.refused : undefined;
const next = (p: Project, e: FileEdit) => [...e.also ?? [], e].reduce((x, f) => withText(x, f.path, f.text), p);
const levels = (p: Project, path: string) => checkUnit(p, p.units.find(u => u.integration?.path === path || u.mappingFiles.some(f => f.path === path))!).map(f => `${f.severity} ${f.rule}`);

describe('a new integration', () => {
  const form = { name: 'Order to Invoice', folder: 'orders/', system: 'Web shop' };

  test('has the starting system and nothing else, and no problems', () => {
    const empty = openProject([]), e = done(newIntegration(empty, form)), p = next(empty, e);
    expect(e.path).toBe('orders/integration.json');
    expect(JSON.parse(e.text)).toEqual({ integrationVersion: '0.1', id: 'int_order_to_invoice', version: '0.1', name: 'Order to Invoice', schemas: [], mappingFiles: [], systems: [{ id: 'sys_web_shop', name: 'Web shop' }], flow: { startedBy: 'sys_web_shop', calls: [] } });
    expect(levels(p, e.path)).toEqual([]);
    expect(done(newIntegration(empty, { ...form, folder: ' ' })).path).toBe('integration.json');
    // Taking it away again leaves the project as it was.
    expect([...withText(p, e.path, undefined).files.keys()]).toEqual([]);
  });

  test('never takes the place of a file, or an ID that is there', () => {
    expect(refused(newIntegration(examples, { ...form, folder: 'BMDL-draft/customer-integration' }))).toMatch(/exists already/);
    expect((JSON.parse(done(newIntegration(examples, { ...form, system: 'CRM' })).text) as IntegrationDocument).flow.startedBy).toBe('sys_crm_2');
  });

  test('says what is missing, and refuses a folder that would not be found again', () => {
    expect(refused(newIntegration(examples, { ...form, name: ' ' }))).toMatch(/name/);
    expect(refused(newIntegration(examples, { ...form, system: '' }))).toMatch(/starts/);
    for (const folder of ['../other', '/tmp', 'a//b', '.git', 'node_modules/x', 'C:\\x', 'a:b', 'a/./b', 'end.', 'q?']) expect([folder, refused(newIntegration(examples, { ...form, folder }))]).toEqual([folder, expect.stringMatching(/cannot be used/)]);
  });

  test('folders are listed with those around them', () => {
    expect(foldersOf(examples)).toEqual(expect.arrayContaining(['bmdl-draft', 'bmdl-draft/customer-integration', 'bmdl-draft/customer-integration/schemas']));
  });
});

describe('a new schema', () => {
  test('has no definitions and no problems, and gets its first one in the editor', () => {
    const e = done(newSchema(openProject([]), { name: 'Shop: orders', file: 'schemas/orders.udm.json' })), p = next(openProject([]), e);
    expect(JSON.parse(e.text)).toEqual({ udmVersion: '0.1', id: 'udm_shop_orders', version: '0.1', name: 'Shop: orders', definitions: [] });
    expect(checkSchema(p, e.path)).toEqual([]);
    const first = done(new SchemaEditor(p, e.path).addDefinition({ name: 'Order', base: { object: true }, list: false } as never));
    expect(JSON.parse(first.text).definitions).toEqual([{ id: 'def_order', name: 'Order', type: { object: { elements: [] } } }]);
  });

  test('says what is missing or cannot be written', () => {
    for (const [form, says] of [[{ name: ' ', file: 'a.udm.json' }, /name/], [{ name: 'A', file: 'a.json' }, /ends with/], [{ name: 'A', file: '../a.udm.json' }, /cannot be used/], [{ name: 'A', file: `${SCHEMAS}system-customers.udm.json` }, /exists already/]] as const) expect(refused(newSchema(examples, form))).toMatch(says);
  });
});

describe('a new mapping', () => {
  const type = (file: string, definition: string) => ({ path: `${SCHEMAS}${file}.udm.json`, definition });
  const form: NewMapping = { name: 'Customer to Billing', file: 'bmdl-draft/customer-integration/mappings/new.bmdl.json', output: type('system-customers', 'def_s_customer'), inputs: [{ name: 'customer', type: type('process-customers', 'def_p_customer') }] };
  const named = (file: string) => examples.schemas.find(s => s.path === `${SCHEMAS}${file}.udm.json`)!.doc.definitions.filter(d => d.name).map(d => d.id);
  const real = { ...form, output: type('system-customers', named('system-customers')[0]), inputs: [{ name: 'customer', type: type('process-customers', named('process-customers')[0]) }] };

  test('in a new file, it lists its schemas relative to the file and has no errors', () => {
    const e = done(newMapping(examples, real)), doc = JSON.parse(e.text) as BmdlDocument & { bmdlVersion: string };
    expect(doc).toMatchObject({ bmdlVersion: '0.1', id: 'bmdl_new', version: '0.1', name: 'Customer to Billing', mappings: [{ id: 'map_customer_to_billing', operations: [], inputs: [{ name: 'customer' }] }] });
    expect(doc.mappings[0].schemas).toEqual([{ document: 'udm_s_customer', version: '0.1', path: '../schemas/system-customers.udm.json' }, { document: 'udm_p_customer', version: '0.1', path: '../schemas/process-customers.udm.json' }]);
    expect(e.select).toBe('map_customer_to_billing');
    expect(levels(next(examples, e), e.path).filter(l => l.startsWith('error'))).toEqual([]);
  });

  test('at the end of a file, it changes nothing else there', () => {
    const file = 'bmdl-draft/customer-integration/mappings/billing.bmdl.json', e = done(newMapping(examples, { ...real, file })), before = JSON.parse(examples.files.get(file)!.text!) as BmdlDocument, after = JSON.parse(e.text) as BmdlDocument;
    expect(after.mappings.slice(0, -1)).toEqual(before.mappings);
    expect(after.mappings).toHaveLength(before.mappings.length + 1);
    expect({ ...after, mappings: 0 }).toEqual({ ...before, mappings: 0 });
  });

  test('its first rule can be made in the editor', () => {
    const e = done(newMapping(examples, real)), p = next(examples, e), unit = p.units.find(u => u.mappingFiles.some(f => f.path === e.path))!;
    const first = (file: string, id: string) => { const d = p.schemas.find(s => s.path === `${SCHEMAS}${file}.udm.json`)!.doc.definitions.find(x => x.id === id)!; return 'object' in d.type ? d.type.object.elements[0].id : ''; };
    const plan = connect({ project: p, unit, mapping: e.select }, `input:customer/${first('process-customers', real.inputs[0].type.definition)}`, `output/${first('system-customers', real.output.definition)}`);
    expect('options' in plan && plan.options.length).toBe(1);
    expect(mappingsOf(unit).find(m => m.mapping.id === e.select)!.mapping.operations).toEqual([]);
  });

  test('says what is missing or cannot be written', () => {
    const input = real.inputs[0];
    for (const [change, says] of [
      [{ name: '' }, /name/], [{ output: undefined }, /fills/], [{ inputs: [] }, /at least one/], [{ inputs: [{ name: 'a' }] }, /Choose what "a" is/], [{ inputs: [{ ...input, name: ' ' }] }, /each input a name/],
      [{ inputs: [{ ...input, name: 'a.b' }] }, /dot/], [{ inputs: [input, input] }, /Two inputs/], [{ file: 'x.json' }, /ends with/], [{ file: '../x.bmdl.json' }, /cannot be used/], [{ file: 'a/.bmdl.json' }, /cannot be used/],
    ] as [Partial<NewMapping>, RegExp][]) expect(refused(newMapping(examples, { ...real, ...change }))).toMatch(says);
  });

  test('for a message part, both files change in one step', () => {
    const editor = new IntegrationEditor(examples, CUSTOMER), part = editor.model.entity(assignmentKey({ call: 'call_papi', part: 'part_p_customer_request' })) as Of<'assignment'>, from = editor.model.origins(part).find(o => editor.typeOf(o.part))!.ref;
    const e = done(editor.addMapping(part, { name: 'Forward', file: 'bmdl-draft/customer-integration/mappings/forward.bmdl.json', inputs: [{ name: 'message', from }] })), p = next(examples, e), now = new IntegrationEditor(p, CUSTOMER);
    expect(e.also!.map(f => f.path)).toEqual(['bmdl-draft/customer-integration/mappings/forward.bmdl.json']);
    expect(now.assignmentOf(now.model.entity(part.key) as Of<'assignment'>)).toMatchObject({ state: 'mapping', mapping: { name: 'Forward' }, fill: { inputs: { message: from } } });
    expect(levels(p, CUSTOMER).filter(l => l.startsWith('error') || l.endsWith('compatibility'))).toEqual(levels(examples, CUSTOMER).filter(l => l.startsWith('error') || l.endsWith('compatibility')));
  });
});
