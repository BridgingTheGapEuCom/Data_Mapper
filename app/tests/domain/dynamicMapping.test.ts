import { expect, test } from 'vitest';
import { mappingRelations } from '../../src/domain/connections';
import { connect, remove, withText, type Edit, type Place } from '../../src/domain/edit';
import { checkUnit, mappingsOf, openProject } from '../../src/domain/project';
import { ruleAt, writeRule } from '../../src/domain/ruleEdit';
import { valueAt, writeValue } from '../../src/domain/valueEdit';
import { SchemaEditor } from '../../src/domain/schemaEdit';
import { dynamicFiles, VALUES, WORKFLOWS } from './dynamic';

const at = (files: { path: string; text: string }[]): Place => { const project = openProject(files); return { project, unit: project.units.find(u => mappingsOf(u).length)!, mapping: 'map_article' }; };
const operations = (p: Place) => mappingsOf(p.unit)[0].mapping.operations;
const after = (p: Place, e: Edit): Place => { const project = withText(p.project, e.path, e.text); return { project, unit: project.units.find(u => mappingsOf(u).length)!, mapping: p.mapping }; };
const findings = (p: Place) => checkUnit(p.project, p.unit).filter(f => f.severity === 'error' || f.severity === 'warning').map(f => f.message);
const refused = (x: object) => 'refused' in x ? x.refused : 'possible';
const join = (p: Place, a: string, b: string) => { const plan = connect(p, `input:product/${a}`, `output/${b}`); if ('refused' in plan) throw new Error(plan.refused); expect(plan.options).toHaveLength(1); return after(p, plan.options[0].edit); };

test('the checker knows every workflow', () => {
  expect(findings(at(dynamicFiles(WORKFLOWS, VALUES)))).toEqual([]);
});

test('connecting makes the same mapping, field by field', () => {
  let p = at(dynamicFiles());
  p = join(p, 'el_sku', 'el_code');
  p = join(p, 'el_labels/el_label_default', 'el_texts/el_text_main');
  for (const [a, b, inner] of [['el_labels/el_label', 'el_texts/el_text', [['el_label_key', 'el_text_key'], ['el_label_value', 'el_text_value']]], ['el_labels/el_label', 'el_rows', [['el_label_key', 'el_language'], ['el_label_value', 'el_wording']]], ['el_prices/el_price', 'el_costs/el_cost', [['el_price_key', 'el_cost_key'], ['el_price_value/el_amount', 'el_cost_value/el_value']]]] as const) {
    p = join(p, a, b);
    for (const [x, y] of inner) p = join(p, `${a}/${x}`, `${b}/${y}`);
  }
  // Everything but the names of the operations and of the items.
  const plain = (o: unknown) => JSON.stringify(o, (k, v) => k === 'id' || k === 'as' || k === 'from' ? undefined : v);
  expect(operations(p).map(plain).sort()).toEqual(WORKFLOWS.filter(o => o.id !== 'op_german').map(plain).sort());
  expect(findings(p)).toEqual([]);
});

test('what cannot be connected says so', () => {
  const p = at(dynamicFiles());
  expect(refused(connect(p, 'input:product/el_labels/el_label', 'output/el_code'))).toMatch(/is a list, but code takes one value|contains/);
  expect(refused(connect(p, 'input:product/el_labels/el_label/el_label_value', 'output/el_code'))).toMatch(/no loop here goes through/);
  expect(refused(connect(p, 'input:product/el_sku', 'output/el_texts/el_text/el_text_key'))).toMatch(/first$/);
});

test('one entry is found by its name, in the form too', () => {
  const full = at(dynamicFiles(WORKFLOWS, VALUES)), was = valueAt(full, { key: 'output' }, 'germanLabel');
  if ('refused' in was) throw new Error(was.refused);
  // The same is written without it, from what the form had.
  let p = at(dynamicFiles());
  const now = valueAt(p, { key: 'output' });
  if ('refused' in now) throw new Error(now.refused);
  const w = writeValue(p, now, was.draft);
  if ('refused' in w) throw new Error(w.refused);
  p = after(p, w.edit);
  expect(mappingsOf(p.unit)[0].mapping.let).toEqual(VALUES);
  const rule = ruleAt(p, 'output/el_german');
  if ('refused' in rule) throw new Error(rule.refused);
  expect(rule.readable.map(r => r.label)).toContain('germanLabel.(value)');
  expect(rule.readable.map(r => r.label)).toContain('product.labels.default');
});

test('every rule goes through the form without a change, and can be removed', () => {
  const p = at(dynamicFiles(WORKFLOWS, VALUES)), { mapping, path } = mappingsOf(p.unit)[0], all = mappingRelations(mapping, []);
  expect(all).toHaveLength(12);
  for (const r of all) {
    const rule = ruleAt(p, r.target, r);
    if ('refused' in rule) throw new Error(`${r.target}: ${rule.refused}`);
    const w = writeRule(p, rule, structuredClone(rule.draft));
    expect('edit' in w && w.edit.text, r.target).toBe(p.project.files.get(path)!.text);
    expect(refused(remove(p, r, '')), r.target).toBe('possible');
  }
});

test('the schema editor adds and removes entries, and every reference stays', () => {
  const p = at(dynamicFiles(WORKFLOWS, VALUES)), edited = (c: ReturnType<SchemaEditor['setEntries']>) => { if (!('edit' in c)) throw new Error(JSON.stringify(c)); return after(p, c.edit as unknown as Edit); }, editor = (of = p) => new SchemaEditor(of.project, 'product.udm.json');
  const model = editor().setField('el_label_value', 'description', 'The label'), next = edited(model);
  expect(operations(next)).toEqual(operations(p));
  expect(findings(next)).toEqual([]);
  // Adding and removing again is the same file, with its version.
  const plain = JSON.parse(p.project.files.get('product.udm.json')!.text!);
  plain.udmVersion = '0.1';
  for (const d of plain.definitions) delete d.type.object.entries;
  const text = JSON.stringify(plain, null, 2), old = at([{ path: 'product.udm.json', text }]);
  const added = editor(old).setEntries('def_labels', true);
  if (!('edit' in added)) throw new Error(JSON.stringify(added));
  const doc = JSON.parse(added.edit.text);
  expect([doc.udmVersion, Object.keys(doc.definitions.find((d: any) => d.id === 'def_labels').type.object.entries)]).toEqual(['0.2', ['id', 'key', 'value']]);
  const removed = new SchemaEditor(openProject([{ path: 'product.udm.json', text: added.edit.text }]), 'product.udm.json').setEntries('def_labels', false);
  expect('edit' in removed && JSON.parse(removed.edit.text)).toEqual(JSON.parse(text));
});
