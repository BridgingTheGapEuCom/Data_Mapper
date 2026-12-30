import { describe, expect, test } from 'vitest';
import type { UdmDocument } from '../../src/domain/formats';
import { withText } from '../../src/domain/edit';
import { openProject, type Project } from '../../src/domain/project';
import { checkSchema } from '../../src/domain/schema';
import type { Change, FileEdit } from '../../src/domain/change';
import { SchemaEditor } from '../../src/domain/schemaEdit';
import { exampleFiles, frozenExamples } from './examples';

const examples = frozenExamples(), ORDERS = 'complex_example/order-batch.udm.json', INVOICE = 'bmdl-draft/order-to-invoice/billing-invoice.udm.json', ORDER = 'bmdl-draft/order-to-invoice/eshop-order.udm.json';
const editorOf = (project: Project, path: string) => new SchemaEditor(project, path);
const done = (c: Change): FileEdit => { if ('refused' in c) throw new Error(c.refused); return c.edit; };
const docOf = (e: FileEdit) => JSON.parse(e.text) as UdmDocument;
const itemOf = (e: SchemaEditor, id: string) => e.model.item(e.model.own(id)!)!;
const originalOf = (path: string, project = examples) => project.files.get(path)!.text!;
/** The lines that are new and the ones that are gone. A comma does not count. */
function difference(before: string, after: string) {
  const lines = (t: string) => t.split('\n').map(l => l.trim().replace(/,$/, '')), left = lines(before), added: string[] = [];
  for (const l of lines(after)) { const i = left.indexOf(l); if (i < 0) added.push(l); else left.splice(i, 1); }
  return { added, gone: left };
}
/** A small schema, with things that the application does not know. */
const smallText = `{
    "udmVersion": "0.1", "id": "udm_small", "version": "1", "owner": { "team": "ERP" },
    "definitions": [
        { "id": "def_root", "name": "Root", "note": 1, "type": { "object": { "sealed": true, "elements": [
            { "id": "el_a", "name": "a", "role": "property", "required": true, "nullable": false, "x-new": [1,2], "type": { "builtin": "string" } },
            { "id": "el_b", "name": "b", "role": "property", "required": false, "nullable": true, "type": { "ref": { "definition": "def_b" } } }
        ] } } },
        { "id": "def_b", "type": { "object": { "elements": [ { "id": "el_c", "name": "c", "role": "property", "required": true, "nullable": false, "type": { "ref": { "definition": "def_c" } } } ] } } },
        { "id": "def_c", "type": { "builtin": "string" }, "constraints": [{ "kind": "maxLength", "value": 5, "source": "xsd" }] },
        { "id": "def_left", "type": { "builtin": "string" } }
    ]
}`;
const small = () => openProject([{ path: 'small.udm.json', text: smallText }]);
const next = (p: Project, e: FileEdit) => withText(p, e.path, e.text);

describe('every field of every example', () => {
  test.each(examples.schemas.map(s => s.path))('%s', path => {
    const editor = editorOf(examples, path), text = originalOf(path);
    for (const e of editor.model.doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : [])) {
      expect(done(editor.setField(e.id, 'name', e.name)).text).toBe(text);
      expect(done(editor.setField(e.id, 'required', e.required)).text).toBe(text);
      const renamed = done(editor.setField(e.id, 'name', 'Renamed "field"'));
      expect(difference(text, renamed.text).added).toHaveLength(1);
      expect(done(editorOf(next(examples, renamed), path).setField(e.id, 'name', e.name)).text).toBe(text);
      // A property that is added and taken out again leaves nothing behind.
      if (e.description === undefined) { const x = done(editor.setField(e.id, 'description', 'Text')); expect(done(editorOf(next(examples, x), path).setField(e.id, 'description', undefined)).text).toBe(text); }
      const removal = editor.removal(itemOf(editor, e.id));
      if ('refused' in removal) throw new Error(removal.refused);
      const after = docOf(removal.edit), left = after.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements.map(x => x.id) : []);
      expect(left).not.toContain(e.id);
      expect(difference(text, removal.edit.text).added.filter(l => !/^"elements": \[\]$|^[\]}]+$/.test(l))).toEqual([]);
      // Removing leaves no anonymous definition behind and removes no reusable one.
      expect(after.definitions.filter(d => d.name).map(d => d.id)).toEqual(editor.model.doc.definitions.filter(d => d.name).map(d => d.id));
      expect(checkSchema(next(examples, removal.edit), path).filter(f => f.message.includes('not used'))).toEqual([]);
    }
  });
});

test('a change keeps what the application does not know, and everything around it', () => {
  const p = small(), e = done(editorOf(p, 'small.udm.json').setField('el_a', 'sensitive', true));
  expect(e.text).toBe(smallText.replace('"nullable": false, "x-new"', '"nullable": false, "sensitive": true, "x-new"'));
  const all = done(editorOf(p, 'small.udm.json').setConstraint({ definition: 'def_c' }, 'maxLength', 9));
  expect(all.text).toBe(smallText.replace('"value": 5', '"value": 9'));
  const windows = smallText.replaceAll('\n', '\r\n'), q = openProject([{ path: 'small.udm.json', text: windows }]), f = done(editorOf(q, 'small.udm.json').addDefinition({ name: 'New', base: { object: true }, list: false }));
  expect(f.text.replaceAll('\r\n', '')).not.toContain('\n');
});

test('required, nullable and sensitive are written as chosen and never made up', () => {
  const editor = editorOf(small(), 'small.udm.json'), add = done(editor.addField('def_root', 'el_a', { name: 'e-mail', base: { builtin: 'string' }, list: false, required: false, nullable: true, role: 'property' }));
  const elements = (docOf(add).definitions[0].type as { object: { elements: unknown[] } }).object.elements;
  expect(elements[1]).toEqual({ id: 'el_e_mail', name: 'e-mail', role: 'property', required: false, nullable: true, type: { builtin: 'string' } });
  expect(add.select).toBe('el_e_mail');
});

test('new objects and lists get anonymous definitions, and the checker has nothing to say about them', () => {
  let p = small();
  const step = (c: (e: SchemaEditor) => Change) => { const e = done(c(editorOf(p, 'small.udm.json'))); p = next(p, e); return docOf(e); };
  const before = checkSchema(p, 'small.udm.json');
  let doc = step(e => e.addField('def_root', undefined, { name: 'Lines', base: { object: true }, list: true, required: true, nullable: false, role: 'property' }));
  expect(doc.definitions.slice(-2)).toEqual([{ id: 'def_lines', type: { object: { elements: [] } } }, { id: 'def_lines_list', type: { array: { items: { ref: { definition: 'def_lines' } } } } }]);
  doc = step(e => e.addField(e.room(itemOf(e, 'el_lines'))!.into.id, undefined, { name: 'sku', base: { builtin: 'string' }, list: false, required: true, nullable: false, role: 'property' }));
  expect(doc.definitions.find(d => d.id === 'def_lines')).toMatchObject({ type: { object: { elements: [{ id: 'el_sku' }] } } });
  expect(checkSchema(p, 'small.udm.json')).toEqual(before);
});

test('a type is changed: simple, reusable, object, and list on and off', () => {
  let p = small();
  const at = () => editorOf(p, 'small.udm.json'), step = (c: Change) => { p = next(p, done(c)); return at(); };
  let e = at();
  // A simple type with limits keeps them.
  e = step(e.setBase(itemOf(e, 'el_c'), { builtin: 'integer' }));
  expect(e.model.schemas.definition('def_c')).toMatchObject({ type: { builtin: 'integer' }, constraints: [{ kind: 'maxLength' }] });
  // A list keeps what is in it, both ways.
  const text = originalOf('small.udm.json', p);
  e = step(e.setList(itemOf(e, 'el_b'), true));
  expect(e.model.typeText(itemOf(e, 'el_b').element!.type)).toBe('list of object');
  e = step(e.setItems('def_b_list', 'minItems', 1));
  expect(e.model.schemas.definition('def_b_list')!.type).toEqual({ array: { items: { ref: { definition: 'def_b' } }, minItems: 1 } });
  e = step(e.setList(itemOf(e, 'el_b'), false));
  expect(originalOf('small.udm.json', p)).toBe(text);
  // An object that is replaced goes, together with the definitions in it. One that was not used before stays.
  e = step(e.setBase(itemOf(e, 'el_b'), { definition: 'def_root' }));
  expect(e.model.doc.definitions.map(d => d.id)).toEqual(['def_root', 'def_left']);
});

test('the first limit makes an anonymous definition, and taking it away keeps the definition', () => {
  let p = small();
  const e = editorOf(p, 'small.udm.json'), x = itemOf(e, 'el_a');
  p = next(p, done(e.setConstraint({ slot: e.slot(x)!, name: 'a' }, 'enum', ['A', 'B'])));
  const f = editorOf(p, 'small.udm.json');
  expect(itemOf(f, 'el_a')).toMatchObject({ element: { type: { ref: { definition: 'def_a' } } }, types: [{ type: { builtin: 'string' }, constraints: [{ kind: 'enum', value: ['A', 'B'] }] }] });
  expect(docOf(done(f.setConstraint({ definition: 'def_a' }, 'enum', undefined))).definitions.find(d => d.id === 'def_a')).toEqual({ id: 'def_a', type: { builtin: 'string' } });
});

test('small facts are written where they belong, need version 0.2, and leave nothing behind', () => {
  let p = small();
  const step = (c: (e: SchemaEditor) => Change) => { const e = done(c(editorOf(p, 'small.udm.json'))); p = next(p, e); return docOf(e); };
  let doc = step(e => e.setField('el_a', 'examples', ['x']));
  expect([doc.udmVersion, (doc.definitions[0].type as { object: { elements: unknown[] } }).object.elements[0]]).toEqual(['0.2', expect.objectContaining({ examples: ['x'] })]);
  step(e => e.setField('el_a', 'deprecated', true)); step(e => e.setField('el_a', 'access', 'readOnly')); step(e => e.setDescription('def_c', 'A code'));
  doc = step(e => e.setConstraint({ definition: 'def_c' }, 'format', 'code'));
  expect(Object.keys(doc.definitions[2])).toEqual(['id', 'description', 'type', 'constraints']);
  step(e => e.setList(itemOf(e, 'el_b'), true)); doc = step(e => e.setItems('def_b_list', 'uniqueItems', true));
  expect(doc.definitions.find(d => d.id === 'def_b_list')!.type).toEqual({ array: { items: { ref: { definition: 'def_b' } }, uniqueItems: true } });
  // The file has things that are not known on purpose, to see that they stay.
  expect(checkSchema(p, 'small.udm.json').filter(f => f.severity === 'error' && !f.message.endsWith('is not known here'))).toEqual([]);
  // Without all of it, the file is what it was, also its version.
  step(e => e.setList(itemOf(e, 'el_b'), false)); step(e => e.setConstraint({ definition: 'def_c' }, 'format', undefined)); step(e => e.setDescription('def_c', undefined));
  for (const k of ['examples', 'deprecated', 'access'] as const) step(e => e.setField('el_a', k, undefined));
  expect(originalOf('small.udm.json', p)).toBe(smallText);
});

test('promoting only adds a name', () => {
  const e = editorOf(examples, ORDERS), id = e.model.doc.definitions.find(d => !d.name)!.id, promoted = done(e.setDefinitionName(id, 'Metadata'));
  expect(difference(originalOf(ORDERS), promoted.text)).toEqual({ added: ['"name": "Metadata"'], gone: [] });
  expect(e.setDefinitionName(id, ' ')).toEqual({ refused: 'A reusable definition needs a name' });
});

test('a definition that is used is not removed', () => {
  const e = editorOf(examples, ORDERS), money = e.model.doc.definitions.find(d => d.name === 'MoneyType')!, own = e.model.doc.definitions.find(d => !d.name)!;
  expect(e.removal({ definition: money, types: [] })).toEqual({ refused: 'Used in 7 places. Give those fields another type first' });
  expect(e.removal({ definition: own, types: [] })).toEqual({ refused: 'This belongs to a field. Remove the field, or give it another type' });
});

test('a question names the mappings that a change would break', () => {
  const removed = editorOf(examples, ORDER), used = removed.removal(itemOf(removed, removed.model.doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.name === 'currency')!.id));
  expect(used).toMatchObject({ what: 'Remove this field', edit: { question: { text: expect.stringContaining('the mapping "Create Invoice: body"') } } });
  expect(done(editorOf(examples, INVOICE).setDocument('version', '0.2')).question!.text).toMatch(/^Version 0\.1 is used by the mapping .* will not find this schema until/);
  expect(done(editorOf(examples, INVOICE).setDocument('name', 'Other')).question).toBeUndefined();
  expect(done(editorOf(small(), 'small.udm.json').setDocument('version', '2')).question).toBeUndefined();
});

test('new IDs are not used anywhere else, and an ID that is there twice is not touched', () => {
  const files = exampleFiles().filter(f => f.path === ORDER), text = files[0].text!, first = /"id": "(el_\w+)"/.exec(text)![1], second = [...text.matchAll(/"id": "(el_\w+)"/g)][1][1];
  const p = openProject([{ path: ORDER, text: text.replace(`"id": "${second}"`, `"id": "${first}"`) }]);
  expect(editorOf(p, ORDER).setField(first, 'name', 'x')).toEqual({ refused: expect.stringContaining('more than once') });
  const e = editorOf(small(), 'small.udm.json');
  expect(done(e.addField('def_root', undefined, { name: 'A', base: { builtin: 'string' }, list: false, required: true, nullable: true, role: 'property' })).select).toBe('el_a_2');
});
