import { describe, expect, test } from 'vitest';
import type { Element, Type, UdmDocument } from '../../src/domain/formats';
import { checkUnit, openProject } from '../../src/domain/project';
import { checkSchema, copiesOf, SchemaModel } from '../../src/domain/schema';
import { rows, type TreeNode } from '../../src/domain/tree';
import { exampleFiles, frozenExamples } from './examples';

const project = frozenExamples();
const modelOf = (path: string) => new SchemaModel(project.schemas.find(s => s.path === path)!.doc);
const orders = modelOf('complex_example/order-batch.udm.json');
const field = (id: string, type: Type, more?: Partial<Element>): Element => ({ id, name: id, role: 'property', required: true, nullable: false, type, ...more });
const ref = (definition: string): Type => ({ ref: { definition } });
const small = (...definitions: UdmDocument['definitions']) => new SchemaModel({ id: 'udm', version: '1', definitions });
const labels = (nodes: TreeNode[]) => nodes.map(n => n.label);

describe('every example schema', () => {
  test.each(project.schemas.map(s => s.path))('%s', path => {
    const { doc } = project.schemas.find(s => s.path === path)!, model = new SchemaModel(doc);
    expect(checkSchema(project, path).filter(f => f.severity === 'error' || f.severity === 'warning')).toEqual([]);
    const elements = doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => ({ d, e })) : []);
    for (const { d, e } of elements) {
      // Both views have the field, and its key leads back to the same field.
      for (const key of [model.find(e.id), model.own(e.id)]) expect(model.item(key!)).toMatchObject({ definition: { id: d.id }, element: { id: e.id } });
      expect(model.missing(e.type)).toBeUndefined();
    }
    for (const d of doc.definitions) {
      expect(model.find(d.id)).toBeDefined();
      expect(model.nameOf(d)).not.toMatch(/\bdef_|\bel_|not used/);
      // An anonymous definition belongs to one place.
      if (!d.name) expect(model.placesOf(d.id)).toHaveLength(1);
    }
    expect(model.definitionList().flatMap(g => g.children!()).map(n => n.key).sort()).toEqual(doc.definitions.map(d => d.id).sort());
  });
});

test('a reusable definition has several places, each with a key of its own', () => {
  const money = orders.doc.definitions.find(d => d.name === 'CurrencyCodeType')!, places = orders.placesOf(money.id);
  expect(places.length).toBeGreaterThan(0);
  const all = rows(orders.structure(), new Set(), 'PostalCode').rows.filter(r => r.node.label.toLowerCase() === 'postalcode').map(r => r.node.key);
  expect(new Set(all).size).toBe(all.length);
});

test('the type says what it is and which reusable definition it uses', () => {
  const m = small({ id: 'root', name: 'Root', type: { object: { elements: [field('codes', ref('list')), field('plain', { builtin: 'date' }), field('gone', ref('nowhere'))] } } },
    { id: 'list', type: { array: { items: ref('code'), minItems: 1 } } }, { id: 'code', name: 'Code', type: { builtin: 'string' }, constraints: [{ kind: 'enum', value: ['A'] }] });
  expect(m.structure()[0].children!().map(n => n.detail)).toEqual(['list of string · Code', 'date', 'missing definition']);
  expect(m.item('root/codes')!.types.map(d => d.id)).toEqual(['list', 'code']);
  // The anonymous list between them is not a place where "Code" is used.
  expect(m.placesOf('code').map(u => u.element?.id)).toEqual(['codes']);
  expect(m.nameOf(m.doc.definitions[1])).toBe('Root / codes');
});

test('definitions that contain each other are shown, and the search ends', () => {
  const m = small({ id: 'a', name: 'A', type: { object: { elements: [field('b1', ref('b'))] } } }, { id: 'b', name: 'B', type: { object: { elements: [field('a1', ref('a'))] } } }, { id: 'self', type: ref('self') });
  expect(labels(m.structure())).toEqual(['A', '(not used)']);
  expect(m.find('a1')).toBe('a/b1/a1');
  expect(m.find('nothing')).toBeUndefined();
  expect(m.placesOf('self')).toEqual([]);
  expect(rows(m.structure(), new Set(), 'a1').matches).toBeGreaterThan(0);
});

test('an incomplete schema is shown as it is', () => {
  const m = small({ id: 'a', name: 'A', type: { object: { elements: [field('x', undefined as unknown as Type, { name: '' }), { id: 'y' } as Element] } } }, { id: 'b', type: {} as Type });
  expect(labels(m.structure()[0].children!())).toEqual(['(no name)', '(no name)']);
  expect(m.structure()[0].children!()[0].detail).toBe('unknown');
  expect(labels(m.definitionList())).toEqual(['Reusable definitions', 'Anonymous definitions']);
});

test('a finding leads to the field or definition, and only this schema is checked', () => {
  const path = 'complex_example/order-batch.udm.json', files = exampleFiles().map(f => f.path === path ? { ...f, text: f.text!.replace('"def_o_metadata" } }', '"def_gone" } }') } : f);
  const found = checkSchema(openProject(files), path);
  expect(found.filter(f => f.severity === 'error')).toMatchObject([{ rule: 'reference', at: { id: 'el_o_metadata' } }]);
  expect(found).toContainEqual(expect.objectContaining({ severity: 'info', at: expect.objectContaining({ id: 'def_o_metadata' }) }));
});

test('copies of the same version in other folders are found', () => {
  expect(copiesOf(project, 'bmdl-draft/customer-integration/schemas/system-customers.udm.json')).toEqual(['bmdl-draft/invoice-integration/schemas/system-crm-customers.udm.json']);
  expect(copiesOf(project, 'complex_example/order-batch.udm.json')).toEqual([]);
});

test('a schema beside an integration only has findings of its own', () => {
  const [folder, path] = ['bmdl-draft/customer-integration', 'bmdl-draft/customer-integration/process-customers.udm.json'], files = exampleFiles().filter(f => f.path.startsWith(`${folder}/`) && !f.path.includes('/schemas/process-customers')), moved = exampleFiles().find(f => f.path === `${folder}/schemas/process-customers.udm.json`)!;
  const broken = files.map(f => f.path === `${folder}/integration.json` ? { ...f, text: f.text!.replaceAll('schemas/process-customers.udm.json', 'process-customers.udm.json').replaceAll('"definition": "def_', '"definition": "gone_') } : f);
  const project = openProject([...broken, { path, text: moved.text }]);
  expect(checkUnit(project, project.units.find(u => u.folder === folder)!).some(f => f.severity === 'error')).toBe(true);
  expect(checkSchema(project, path)).toEqual([]);
});
