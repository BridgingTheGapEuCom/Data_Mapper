import { describe, expect, test } from 'vitest';
import type { Operation } from '../../src/domain/formats';
import { integrationLineage, lineage, type Link } from '../../src/domain/lineage';
import { mappingsOf, Schemas } from '../../src/domain/project';
import { reaches, typeOf } from '../../src/domain/tree';
import { frozenExamples, unitAt } from './examples';

const project = frozenExamples();
const all = project.units.flatMap(unit => mappingsOf(unit).map(m => ({ ...m, unit, links: lineage(m.mapping, m.doc.mappings) })));
const of = (folder: string, id: string) => all.find(m => m.unit.folder === folder && m.mapping.id === id)!;
const byOp = (links: Link[], op: string) => links.filter(l => l.operations.at(-1) === op);
const text = (l: Link, role = 'value') => l.sources.filter(s => s.role === role).map(s => [s.input, ...s.path].join('/')).sort();

describe.each(all.map(m => [`${m.unit.folder}: ${m.mapping.id}`, m] as const))('%s', (_, { mapping, path, doc, links }) => {
  const folder = path.slice(0, path.lastIndexOf('/')), schemas = new Schemas(project, mapping.schemas, folder);

  test('every operation has a link', () => {
    const ids: string[] = [];
    (function visit(ops: Operation[]) {
      for (const o of ops) {
        if (!o.if) ids.push(o.id);
        [o.forEach?.operations, o.then, ...o.elseIf?.map(e => e.then) ?? [], o.else].forEach(x => visit(x ?? []));
      }
    })(mapping.operations);
    expect(new Set(links.map(l => l.operations.at(-1)))).toEqual(new Set([...ids, ...links.map(l => l.operations.at(-1)!).filter(id => doc.mappings.some(m => m !== mapping && JSON.stringify(m).includes(`"${id}"`)))]));
  });

  test('every source and target is a real field', () => {
    for (const l of links) {
      expect(reaches(typeOf(mapping.output), l.target, schemas), l.target.join('/')).toBe(true);
      for (const s of l.sources) {
        const input = mapping.inputs.find(i => i.name === s.input)!;
        expect(reaches(typeOf(input.type), s.path, schemas), `${l.operations}: ${s.input}/${s.path.join('/')}`).toBe(true);
      }
    }
  });
});

describe('sources that are named indirectly', () => {
  const manifest = of('complex_example', 'map_dispatch_manifest').links;

  test('through flatten and group', () => {
    const [link] = byOp(manifest, 'op_origin_warehouse');
    expect(text(link)).toEqual(['batch/el_o_orders/el_o_order/el_o_line_items/el_o_item/el_o_bundle_components/el_o_component/el_o_component_warehouse', 'batch/el_o_orders/el_o_order/el_o_line_items/el_o_item/el_o_fulfillment_warehouse'].sort());
    expect(link.via).toEqual(expect.arrayContaining(['shipments']));
    expect(link.target).toEqual(['el_d_shipments', 'el_d_shipment', 'el_d_origin_warehouse']);
  });

  test('a lookup in another input, chosen by a condition', () => {
    const name = byOp(manifest, 'op_copy_warehouse').find(l => l.target.at(-1) === 'el_d_facility_name')!;
    expect(text(name)).toEqual(['masterData/el_w_warehouse/el_w_facility_name']);
    expect(text(name, 'condition')).toContain('masterData/el_w_warehouse/el_w_warehouse_id');
    expect(name.via).toContain('warehouse');
  });

  test('a rule in words keeps its declared inputs', () => {
    expect(text(byOp(manifest, 'op_carrier_scac')[0])).toEqual(['batch/el_o_orders/el_o_order/el_o_priority', 'batch/el_o_orders/el_o_order/el_o_shipping_address/el_o_country_code', 'masterData/el_w_warehouse/el_w_warehouse_country']);
  });

  test('through a reused mapping', () => {
    const inside = manifest.filter(l => l.operations.includes('op_use_consignee') && l.operations.at(-1) !== 'op_use_consignee');
    expect(inside.length).toBeGreaterThan(3);
    for (const l of inside) {
      expect(l.target.slice(0, 3)).toEqual(['el_d_shipments', 'el_d_shipment', 'el_d_consignee']);
      for (const s of l.sources) expect(s.path.slice(0, 3)).toEqual(['el_o_orders', 'el_o_order', 'el_o_shipping_address']);
    }
  });

  test('two named inputs in one mapping', () => {
    const links = of('bmdl-draft/order-to-invoice', 'map_invoice_body').links;
    expect(new Set(links.flatMap(l => l.sources.map(s => s.input)))).toEqual(new Set(['order', 'customer', 'priceList']));
  });

  test('a rule without inputs has no sources', () => {
    expect(byOp(manifest, 'op_generated_timestamp')[0].sources).toEqual([]);
  });
});

describe('in an integration', () => {
  const links = integrationLineage(unitAt(project, 'bmdl-draft/invoice-integration'));

  test('inputs become message parts of other calls', () => {
    const invoice = links.filter(l => l.mapping === 'map_invoice_body');
    expect(new Set(invoice.map(l => `${l.to.call}/${l.to.part}`))).toEqual(new Set(['call_billing_sapi/part_s_invoice_request']));
    expect(new Set(invoice.flatMap(l => l.from.map(f => `${f.call}/${f.part}`)))).toEqual(new Set(['call_papi/part_p_invoices_request', 'call_crm_sapi/part_s_customer_response']));
  });

  test('an unchanged part is one link and belongs to no mapping', () => {
    const unchanged = links.filter(l => l.kind === 'unchanged');
    expect(unchanged).toHaveLength(6);
    expect(unchanged.every(l => l.mapping === undefined && l.to.path.length === 0)).toBe(true);
  });

  test('a filtered list leads to the real CRM field', () => {
    const street = links.find(l => l.mapping === 'map_invoice_body' && l.via.includes('billingAddresses') && l.kind === 'forEach')!;
    expect(street.from.find(f => f.role === 'value')).toMatchObject({ call: 'call_crm_sapi', path: ['el_s_customer_data', 'el_s_customer_data_addresses'] });
    expect(street.from.find(f => f.role === 'condition')).toMatchObject({ path: ['el_s_customer_data', 'el_s_customer_data_addresses', 'el_s_customer_data_addresses_type'] });
  });

  test('conditional targets are marked', () => {
    const answer = integrationLineage(unitAt(project, 'bmdl-draft/customer-integration')).filter(l => l.mapping === 'map_acknowledgement');
    expect(answer).toHaveLength(2);
    expect(answer.every(l => l.conditional && l.from.every(f => f.part === 'part_p_customer_status' && f.role === 'condition'))).toBe(true);
  });
});
