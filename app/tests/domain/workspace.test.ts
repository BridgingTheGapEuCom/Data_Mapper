import { describe, expect, test } from 'vitest';
import { checkUnit, mappingsOf, Schemas } from '../../src/domain/project';
import { fields, rows, typeOf, type TreeNode } from '../../src/domain/tree';
import { columns, firstExpanded, integrationWorkspace, mappingWorkspace, type Workspace } from '../../src/domain/workspace';
import { frozenExamples, unitAt } from './examples';

const project = frozenExamples();
const integration = (name: string) => {
  const unit = unitAt(project, `bmdl-draft/${name}`);
  return integrationWorkspace(project, unit, checkUnit(project, unit));
};
const outline = (w: Workspace) => w.layers.map(l => [l.title, ...l.contexts.flatMap(c => c.sections.flatMap(s => [s.label, ...s.parts.map(p => `- ${p.label}`)]))].filter(Boolean));

describe('layers', () => {
  test('a REST integration has a layer per call, with requests and responses', () => {
    const w = integration('invoice-integration');
    expect(w.layers.map(l => l.title)).toEqual(['Experience API', 'Process API', 'CRM System API', 'CRM', 'Billing System API', 'Billing']);
    expect(outline(w)[2]).toEqual(['CRM System API', 'Request', '- Path parameters', '- Headers', 'Response 200', '- Body', 'Error 404']);
    expect(w.layers[0].contexts[0].detail).toContain('called by eShop');
  });

  test('messaging keeps its own words', () => {
    const w = integration('customer-integration');
    expect(outline(w)[0]).toEqual(['Experience API', 'Message', '- Headers', '- Payload', '- Acknowledgement status', 'Acknowledgement ACK', 'Negative acknowledgement NACK']);
    expect(outline(w)[1]).toContain('- HTTP status');
    expect(outline(w)[3]).toEqual(['Billing', 'Request', '- Payload']);
  });

  test('a part says where its content comes from', () => {
    const parts = Object.fromEntries(integration('invoice-integration').layers.flatMap(l => l.contexts[0].sections.flatMap(s => s.parts.map(p => [p.id, p.origin]))));
    expect(parts['call_billing_sapi/part_s_invoice_request']).toBe('Filled by "Create invoice: body"');
    expect(parts['call_papi/part_p_invoices_request']).toBe('Passed on unchanged from Experience API');
    expect(parts['call_crm/part_crm_header']).toBe('No mapping yet');
    expect(parts['call_eapi/part_e_invoices_request']).toBeUndefined();
  });

  test('a mapping definition shows all its inputs and its output', () => {
    const { mapping, path } = mappingsOf(unitAt(project, 'bmdl-draft/order-to-invoice')).find(m => m.mapping.id === 'map_invoice_body')!;
    expect(mappingWorkspace(project, path, mapping).layers.map(l => [l.title, l.contexts[0].title])).toEqual([['order', 'Input'], ['customer', 'Input'], ['priceList', 'Input'], ['Output', 'Filled by this mapping']]);
  });
});

describe('columns', () => {
  const w = integration('invoice-integration'), ids = (opened: string[], hidden: string[] = []) => columns(w, opened, hidden).map(c => c.id);
  const part = 'call_billing_sapi/part_s_invoice_request';

  test('a part or a message opens beside its layer and closes again', () => {
    const before = structuredClone(ids([]));
    expect(ids([part])).toEqual(['call_eapi', 'call_papi', 'call_crm_sapi', 'call_crm', 'call_billing_sapi', `view:${part}`, 'call_billing']);
    expect(ids(['call_crm:request:0'])[4]).toBe('view:call_crm:request:0');
    expect(ids([])).toEqual(before);
  });

  test('the fields of a view are the same fields', () => {
    const keys = (nodes: TreeNode[]): string[] => nodes.flatMap(n => [n.key, ...keys(n.children?.() ?? [])]);
    const all = columns(w, [part]), view = all.find(c => c.view)!, layer = all.find(c => c.id === 'call_billing_sapi')!;
    expect(keys(layer.roots)).toEqual(expect.arrayContaining(keys(view.roots)));
  });

  test('hiding a layer also hides its views', () => {
    expect(ids([part], ['call_billing_sapi'])).toEqual(['call_eapi', 'call_papi', 'call_crm_sapi', 'call_crm', 'call_billing']);
  });

  test('a layer can hold several contexts', () => {
    const joined = { layers: [{ id: 'both', title: 'Process API', contexts: [w.layers[1].contexts[0], w.layers[2].contexts[0]] }] };
    const [column] = columns(joined, []);
    expect(column.roots.map(r => [r.kind, r.key])).toEqual([['group', 'call_papi'], ['group', 'call_crm_sapi']]);
  });

  test('field keys are unique, also when a definition is used twice', () => {
    for (const unit of project.units) for (const layer of [
      ...unit.integration ? integrationWorkspace(project, unit, checkUnit(project, unit)).layers : [],
      ...mappingsOf(unit).flatMap(m => mappingWorkspace(project, m.path, m.mapping).layers),
    ]) {
      const keys = (nodes: TreeNode[]): string[] => nodes.flatMap(n => [n.key, ...keys(n.children?.() ?? [])]);
      const found = keys(columns({ layers: [layer] }, []).flatMap(c => c.roots));
      expect(new Set(found).size).toBe(found.length);
    }
  });
});

describe('schema tree', () => {
  const doc = project.schemas.find(s => s.doc.id === 'udm_order_batch')!.doc, schemas = Schemas.of(doc);
  const roots = fields(typeOf({ document: doc.id, definition: 'def_o_batch' }), schemas, 'batch');

  test('shows names and types, and starts closed', () => {
    const { rows: found } = rows(roots, new Set());
    expect(found.every(r => r.level === 1)).toBe(true);
    expect(found.map(r => r.node.label)).toContain('BatchMetadata');
    expect(found.some(r => r.node.label.startsWith('el_'))).toBe(false);
  });

  test('a filter shows matches inside closed fields, with what contains them', () => {
    const { rows: found, matches } = rows(roots, new Set(), 'countrycode');
    expect(matches).toBeGreaterThan(0);
    expect(found[0].level).toBe(1);
    expect(found.at(-1)!.node.label).toBe('CountryCode');
  });

  test('a definition that contains itself can be opened and searched', () => {
    const el = (id: string, name: string, type: object) => ({ id, name, role: 'property', required: false, nullable: false, type });
    const own = Schemas.of({ id: 'u', version: '1', definitions: [
      { id: 'def_node', name: 'Node', type: { object: { elements: [el('el_name', 'name', { builtin: 'string' }), el('el_children', 'children', { ref: { definition: 'def_list' } })] } } },
      { id: 'def_list', type: { array: { items: { ref: { definition: 'def_node' } } } } },
    ] } as never);
    const nodes = fields(typeOf({ document: 'u', definition: 'def_node' }), own, 'n');
    expect(nodes[1].detail).toBe('list of object');
    const deep = rows(nodes, new Set(['n/el_children', 'n/el_children/el_children'])).rows;
    expect(deep.map(r => r.level)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(rows(nodes, new Set(), 'name').matches).toBeLessThan(5);
  });

  test('positions are counted among the visible siblings', () => {
    const { rows: found } = rows(roots, new Set([roots[0].key]));
    for (const r of found) {
      const group = found.filter(x => x.parent === r.parent && x.level === r.level);
      expect(r.siblings).toBe(group.length);
      expect(group[r.position - 1]).toBe(r);
    }
  });
});

test('messages and content are open at first, headers and nested fields are not', () => {
  const [, papi] = columns(integration('invoice-integration'), []);
  const open = firstExpanded(papi.roots);
  expect(open).toContain('call_papi/part_p_invoices_request');
  expect(open).not.toContain('call_papi/part_p_invoices_header');
});
