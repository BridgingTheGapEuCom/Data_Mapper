import type { BmdlDocument, Definition, Element, Mapping, Operation, UdmDocument } from '../../src/domain/formats';

// A small project with objects whose field names nobody knows before. The same files are used in the browser.

type Type = Definition['type'];
const el = (id: string, name: string, type: Type, required = false): Element => ({ id, name, role: 'property', required, nullable: false, type });
const text: Type = { builtin: 'string' }, ref = (definition: string): Type => ({ ref: { definition } });
/** The IDs of the entry, its name and its value are "<id>", "<id>_key" and "<id>_value". */
const map = (id: string, value: Type, elements: Element[] = []): Type => ({ object: { elements, entries: { id, key: { id: `${id}_key`, type: text }, value: { id: `${id}_value`, type: value, nullable: false } } } });
const object = (...elements: Element[]): Type => ({ object: { elements } });

const PRODUCT: UdmDocument = { udmVersion: '0.2', id: 'udm_product', version: '1', name: 'Product', definitions: [
  { id: 'def_product', name: 'Product', type: object(el('el_sku', 'sku', text, true), el('el_labels', 'labels', ref('def_labels')), el('el_prices', 'prices', ref('def_prices'))) },
  // A field with a name and any others.
  { id: 'def_labels', type: map('el_label', text, [el('el_label_default', 'default', text)]) },
  { id: 'def_prices', type: map('el_price', ref('def_price')) },
  { id: 'def_price', type: object(el('el_amount', 'amount', { builtin: 'decimal' }), el('el_unit', 'unit', text)) },
] };
const ARTICLE: UdmDocument = { udmVersion: '0.2', id: 'udm_article', version: '1', name: 'Article', definitions: [
  { id: 'def_article', name: 'Article', type: object(el('el_code', 'code', text), el('el_german', 'german', text), el('el_texts', 'texts', ref('def_texts')), el('el_rows', 'rows', { array: { items: ref('def_row') } }), el('el_costs', 'costs', ref('def_costs'))) },
  { id: 'def_texts', type: map('el_text', text, [el('el_text_main', 'main', text)]) },
  { id: 'def_row', type: object(el('el_language', 'language', text), el('el_wording', 'wording', text)) },
  { id: 'def_costs', type: map('el_cost', ref('def_cost')) },
  { id: 'def_cost', type: object(el('el_value', 'value', { builtin: 'decimal' })) },
] };
const mapping = (operations: Operation[], values: Let): BmdlDocument & { bmdlVersion: string } => ({ bmdlVersion: '0.1', id: 'bmdl_article', version: '1', name: 'Product to article', mappings: [{ id: 'map_article', name: 'Product to article', schemas: [{ document: 'udm_product', version: '1' }, { document: 'udm_article', version: '1' }], inputs: [{ name: 'product', type: { document: 'udm_product', definition: 'def_product' } }], output: { document: 'udm_article', definition: 'def_article' }, ...values?.length && { let: values }, operations }] });

type Let = Mapping['let'];
const from = (from: string, ...path: string[]) => ({ from, ...path.length && { path } });
/** The entry with one name. */
export const VALUES = [{ name: 'germanLabel', function: 'find', inputs: { items: from('product', 'el_labels', 'el_label') }, as: 'entry', where: { equals: [from('entry', 'el_label_key'), { literal: 'de' }] }, onMultiple: 'first', onNoMatch: 'missing' }] as unknown as Let;
/** Everything that a mapping can say about dynamic entries, with nothing but the operations that BMDL has. */
export const WORKFLOWS: Operation[] = [
  { id: 'op_code', map: { source: from('product', 'el_sku'), target: ['el_code'] } },
  // One entry by its name: see VALUES.
  { id: 'op_german', map: { source: from('germanLabel', 'el_label_value'), target: ['el_german'] } },
  // A field with a name beside entries, and entries to entries.
  { id: 'op_main', map: { source: from('product', 'el_labels', 'el_label_default'), target: ['el_texts', 'el_text_main'] } },
  { id: 'op_texts', forEach: { source: from('product', 'el_labels', 'el_label'), as: 'label', target: ['el_texts', 'el_text'], operations: [
    { id: 'op_text_name', map: { source: from('label', 'el_label_key'), target: ['el_text_key'] } },
    { id: 'op_text_value', map: { source: from('label', 'el_label_value'), target: ['el_text_value'] } },
  ] } },
  // Entries to the rows of a list.
  { id: 'op_rows', forEach: { source: from('product', 'el_labels', 'el_label'), as: 'label', target: ['el_rows'], operations: [
    { id: 'op_language', map: { source: from('label', 'el_label_key'), target: ['el_language'] } },
    { id: 'op_wording', map: { source: from('label', 'el_label_value'), target: ['el_wording'] } },
  ] } },
  // Entries whose values have fields.
  { id: 'op_costs', forEach: { source: from('product', 'el_prices', 'el_price'), as: 'price', target: ['el_costs', 'el_cost'], operations: [
    { id: 'op_cost_name', map: { source: from('price', 'el_price_key'), target: ['el_cost_key'] } },
    { id: 'op_cost_value', map: { source: from('price', 'el_price_value', 'el_amount'), target: ['el_cost_value', 'el_value'] } },
  ] } },
] as Operation[];
export const dynamicFiles = (operations: Operation[] = [], values: Let = []) => [['product.udm.json', PRODUCT], ['article.udm.json', ARTICLE], ['mapping.bmdl.json', mapping(operations, values)]].map(([path, doc]) => ({ path: path as string, text: JSON.stringify(doc, null, 2) }));
