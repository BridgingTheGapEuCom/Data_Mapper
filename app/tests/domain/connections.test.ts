import { describe as group, expect, test } from 'vitest';
import { integrationRelations, linesOf, linesOfRow, locate, mappingRelations, markers, relationsOf, relationsOfRow, route } from '../../src/domain/connections';
import { describe, findingText } from '../../src/domain/describe';
import { checkUnit, mappingsOf, Schemas } from '../../src/domain/project';
import { columns, integrationWorkspace, mappingWorkspace } from '../../src/domain/workspace';
import { frozenExamples, unitAt } from './examples';

const project = frozenExamples();
const integration = (name: string) => {
  const unit = unitAt(project, `bmdl-draft/${name}`), findings = checkUnit(project, unit);
  const shown = columns(integrationWorkspace(project, unit, findings), []);
  return { unit, findings, shown, relations: integrationRelations(unit), parts: shown.flatMap(c => Object.keys(c.parts)), names: new Schemas(project, unit.integration!.doc.schemas, unit.folder).names() };
};
const invoice = integration('invoice-integration'), customer = integration('customer-integration');
const REQUEST = 'call_billing_sapi/part_s_invoice_request';

group('relationships', () => {
  test('every one has its own identity and both ends are in the workspace', () => {
    for (const { relations, parts } of [invoice, customer]) {
      expect(new Set(relations.map(r => r.id)).size).toBe(relations.length);
      for (const key of relations.flatMap(r => [r.target, ...r.sources.map(s => s.key)])) expect(parts.some(p => key === p || key.startsWith(`${p}/`)), key).toBe(true);
    }
  });

  test('one mapping connects layers that are not next to each other', () => {
    const order = invoice.shown.map(c => c.id), at = (key: string) => order.indexOf(key.split('/')[0]);
    const lines = linesOf(invoice.relations.filter(r => r.part === REQUEST));
    expect(new Set(lines.map(l => at(l.to) - at(l.from)))).toEqual(new Set([2, 3]));
  });

  test('a field has its own relationships and those inside it, but not those of a loop around it', () => {
    const loop = invoice.relations.find(r => r.kind === 'forEach')!, inner = invoice.relations.find(r => r.kind === 'map' && r.target.startsWith(`${loop.target}/`))!;
    expect(relationsOf(invoice.relations, inner.target).map(r => r.kind).sort()).toEqual(['map', 'unchanged']);
    expect(relationsOf(invoice.relations, loop.target)).toEqual(expect.arrayContaining([loop, inner]));
  });

  test('a field in an unchanged part belongs to that part', () => {
    const found = relationsOf(invoice.relations, 'call_papi/part_p_invoices_created/el_p_invoices_created_invoice_id');
    expect(found.map(r => r.kind)).toEqual(['unchanged', 'unchanged']);
  });

  test('a message stands for all its parts', () => {
    const column = invoice.shown.find(c => c.id === 'call_crm_sapi')!, section = column.roots[0].key;
    expect(new Set(relationsOfRow(invoice.relations, column, section).filter(r => r.kind !== 'unchanged').map(r => r.mapping))).toEqual(new Set(['map_customer_path']));
  });

  test('a mapping definition uses its inputs and output', () => {
    const { mapping, doc, path } = mappingsOf(unitAt(project, 'bmdl-draft/order-to-invoice')).find(m => m.mapping.id === 'map_invoice_body')!;
    const parts = columns(mappingWorkspace(project, path, mapping), []).flatMap(c => Object.keys(c.parts));
    for (const r of mappingRelations(mapping, doc.mappings)) {
      expect(r.part).toBe('output');
      for (const s of r.sources) expect(parts).toContain(s.key.split('/')[0]);
    }
  });
});

group('findings', () => {
  test('all errors and warnings of the examples lead somewhere', () => {
    for (const { findings, relations, parts } of [invoice, customer]) for (const f of findings) expect(locate(f, relations, parts), f.message).toBeDefined();
  });

  test('a warning about an operation is at its target', () => {
    const f = invoice.findings.find(x => x.at.operation === 'op_first_name')!, at = locate(f, invoice.relations, invoice.parts)!;
    expect(at.key).toMatch(/_customer_first_name$/);
    const { levels, byRelation } = markers(invoice.findings, invoice.relations, invoice.parts);
    expect(levels.get(at.key!)).toBe('warning');
    expect(byRelation.get(at.relation!)).toEqual([f]);
  });

  test('texts have names, not IDs', () => {
    const f = invoice.findings.find(x => x.at.operation === 'op_first_name')!;
    expect(findingText(f, invoice.names)).toBe('Invoice / customer / firstName: optional source, required target');
    for (const { findings, names } of [invoice, customer]) for (const x of findings) expect(findingText(x, names)).not.toMatch(/\bel_/);
  });
});

group('descriptions', () => {
  const all = project.units.flatMap(unit => mappingsOf(unit).flatMap(m => {
    const names = new Schemas(project, m.mapping.schemas, m.path.slice(0, m.path.lastIndexOf('/'))).names();
    return mappingRelations(m.mapping, m.doc.mappings).map(r => ({ r, d: describe(r.operations, m.mapping, m.doc.mappings, names) }));
  }));
  const of = (op: string) => all.find(x => x.r.operations.at(-1) === op)!.d!;

  test('every relationship of every example can be described, without IDs of fields', () => {
    expect(all.length).toBeGreaterThan(90);
    for (const { r, d } of all) {
      expect(d, r.id).toBeDefined();
      expect(JSON.stringify({ ...d, source: 0 }), r.id).not.toMatch(/\bel_/);
      expect(d!.when.length > 0, r.id).toBe(r.conditional);
    }
  });

  test('words, functions, loops and conditions', () => {
    expect(of('op_carrier_scac')).toMatchObject({ title: 'Rule in words', around: [{ text: 'For each shipment in shipments' }] });
    expect(of('op_carrier_scac').facts[0]).toEqual({ label: 'Rule', text: 'Choose the carrier for this route.' });
    expect(of('op_service_level').title).toBe('Function lookup');
    expect(of('op_service_level').facts).toContainEqual({ label: 'If nothing matches', text: 'error' });
    expect(of('op_copy_warehouse').values.map(v => v.label)).toContain('warehouse');
    const branches = all.filter(x => x.r.mapping === 'map_acknowledgement').map(x => x.d!.when);
    expect(branches).toEqual([['status / Status = 201'], ['not (status / Status = 201)']]);
  });
});

group('lines', () => {
  const place = [{ left: 0, right: 300 }, { left: 348, right: 648 }, { left: 696, right: 996 }, { left: 1044, right: 1344 }];
  const border = (_: number, y: number) => Math.round(y / 28) * 28;
  test('go to the next column and back to the same column', () => {
    expect(route({ column: 0, y: 10 }, { column: 1, y: 50 }, place, border)).toBe('M 300 10 C 324 10, 324 50, 348 50');
    expect(route({ column: 2, y: 10 }, { column: 1, y: 50 }, place, border)).toBe('M 696 10 C 672 10, 672 50, 648 50');
    expect(route({ column: 1, y: 10 }, { column: 1, y: 50 }, place, border)).toBe('M 648 10 C 688 10, 688 50, 648 50');
  });

  test('go behind other columns between two rows, and are drawn only between the columns', () => {
    expect(route({ column: 0, y: 14 }, { column: 2, y: 126 }, place, border)).toBe('M 300 14 C 324 14, 324 84, 348 84 M 648 84 C 672 84, 672 126, 696 126');
    expect(route({ column: 3, y: 14 }, { column: 0, y: 14 }, place, () => 28).match(/M \d+ \d+/g)).toEqual(['M 1044 14', 'M 696 28', 'M 348 28']);
  });

  test('of a lookup key lead to what depends on it, not to the other fields that are read there', () => {
    const { mapping, doc, path } = mappingsOf(unitAt(project, 'complex_example')).find(m => m.mapping.id === 'map_dispatch_manifest')!;
    const all = mappingRelations(mapping, doc.mappings), shown = columns(mappingWorkspace(project, path, mapping), []);
    const key = [...new Set(all.flatMap(r => r.sources.map(s => s.key)))].find(k => k.endsWith('/el_w_warehouse_id'))!;
    const lines = linesOfRow(all, shown[1], key);
    expect(new Set(lines.map(l => l.from))).toEqual(new Set([key]));
    expect(lines.map(l => `${l.to.split('/').at(-1)} ${l.role}`)).toEqual([
      'el_d_warehouse_code value', 'el_d_facility_name condition', 'el_d_warehouse_country condition', 'el_d_carrier_scac condition',
      'el_d_declared_value condition', 'el_d_customs_currency condition', 'el_d_incoterms condition', 'el_d_tax_id condition',
    ]);
    // A target has all the fields that it is made from.
    const target = lines[1].to;
    expect(linesOfRow(all, shown[2], target).length).toBeGreaterThan(2);
  });
});
