import type { BmdlDocument, Definition, Element, Operation, UdmDocument } from '../../src/domain/formats';

// A small project with values of several kinds, and with lists that have null in them. The same files are used in the browser.

type Type = Definition['type'];
const el = (id: string, name: string, type: Type, required = false, nullable = false): Element => ({ id, name, role: 'property', required, nullable, type });
const text: Type = { builtin: 'string' }, number: Type = { builtin: 'decimal' }, ref = (definition: string): Type => ({ ref: { definition } }), list = (items: Type, nullableItems?: true): Type => ({ array: { items, ...nullableItems && { nullableItems } } });
const object = (...elements: Element[]): Type => ({ object: { elements } });
export const union = (kind: string, ...options: [string, string, Type][]): Type => ({ union: { kind, options: options.map(([id, name, type]) => ({ id, name, type })) } });

const CALL: UdmDocument = { udmVersion: '0.2', id: 'udm_call', version: '1', name: 'Call', definitions: [
  { id: 'def_call', name: 'Call', type: object(el('el_id', 'id', ref('def_id'), true), el('el_params', 'params', ref('def_params'), true), el('el_contact', 'contact', ref('def_contact'), true), el('el_value', 'value', ref('Value')), el('el_notes', 'notes', ref('def_notes')), el('el_lines', 'lines', list(ref('def_line'), true))) },
  { id: 'def_id', type: union('types', ['opt_id_text', 'string', text], ['opt_id_number', 'number', number]) },
  // A text, one object, or a list of them.
  { id: 'def_params', type: union('oneOf', ['opt_params_text', 'string', text], ['opt_params_one', 'Param', ref('def_param')], ['opt_params_list', 'list', list(ref('def_param'))]) },
  { id: 'def_param', name: 'Param', type: object(el('el_param_name', 'name', text, true), el('el_param_value', 'value', text)) },
  // Both can be there.
  { id: 'def_contact', type: union('anyOf', ['opt_mail', 'Mail', ref('def_mail')], ['opt_phone', 'Phone', ref('def_phone')]) },
  { id: 'def_mail', name: 'Mail', type: object(el('el_mail', 'mail', text, true)) },
  { id: 'def_phone', name: 'Phone', type: object(el('el_phone', 'phone', text, true)) },
  // It contains itself.
  { id: 'Value', name: 'Value', type: union('anyOf', ['opt_value_text', 'string', text], ['opt_value_list', 'list', list(ref('Value'))]) },
  { id: 'def_notes', type: list(text, true) },
  { id: 'def_line', type: object(el('el_line_text', 'text', text, true)) },
] };
/** The same with other IDs: "el_" becomes "to_el_". */
const twin = (doc: UdmDocument): UdmDocument => ({ ...JSON.parse(JSON.stringify(doc).replace(/"((?:el|def|opt)_\w+|Value)"/g, (_, id) => id === 'Value' ? '"Value"' : `"to_${id}"`).replaceAll('"definition":"Value"', '"definition":"to_Value"').replace('{"id":"Value"', '{"id":"to_Value"')), id: 'udm_task', name: 'Task' });
const TASK = twin(CALL);

const from = (from: string, ...path: string[]) => ({ from, ...path.length && { path } });
export const copy = (id: string, source: string[], target: string[], name = 'call'): Operation => ({ id, map: { source: from(name, ...source), target: target.map(t => t.replace(/^/, 'to_')) } }) as Operation;
/** Each kind to the same kind. */
export const WORKFLOWS: Operation[] = [
  copy('op_id_text', ['el_id', 'opt_id_text'], ['el_id', 'opt_id_text']), copy('op_id_number', ['el_id', 'opt_id_number'], ['el_id', 'opt_id_number']),
  copy('op_params_text', ['el_params', 'opt_params_text'], ['el_params', 'opt_params_text']),
  copy('op_name', ['el_params', 'opt_params_one', 'el_param_name'], ['el_params', 'opt_params_one', 'el_param_name']),
  copy('op_value', ['el_params', 'opt_params_one', 'el_param_value'], ['el_params', 'opt_params_one', 'el_param_value']),
  { id: 'op_list', forEach: { source: from('call', 'el_params', 'opt_params_list'), as: 'param', target: ['to_el_params', 'to_opt_params_list'], operations: [
    copy('op_list_name', ['el_param_name'], ['el_param_name'], 'param'), copy('op_list_value', ['el_param_value'], ['el_param_value'], 'param'),
  ] } } as Operation,
  copy('op_mail', ['el_contact', 'opt_mail', 'el_mail'], ['el_contact', 'opt_mail', 'el_mail']), copy('op_phone', ['el_contact', 'opt_phone', 'el_phone'], ['el_contact', 'opt_phone', 'el_phone']),
];
export const unionFiles = (operations: Operation[] = [], edit: (docs: { call: UdmDocument; task: UdmDocument }) => void = () => {}) => {
  const [call, task] = [CALL, TASK].map(d => structuredClone(d));
  edit({ call, task });
  const mapping = { bmdlVersion: '0.1', id: 'bmdl_task', version: '1', name: 'Call to task', mappings: [{ id: 'map_task', name: 'Call to task', schemas: [{ document: 'udm_call', version: '1' }, { document: 'udm_task', version: '1' }], inputs: [{ name: 'call', type: { document: 'udm_call', definition: 'def_call' } }], output: { document: 'udm_task', definition: 'to_def_call' }, operations }] } as BmdlDocument;
  return [['call.udm.json', call], ['task.udm.json', task], ['mapping.bmdl.json', mapping]].map(([path, doc]) => ({ path: path as string, text: JSON.stringify(doc, null, 2) }));
};
