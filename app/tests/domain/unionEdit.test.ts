import { describe, expect, test } from 'vitest';
import type { FileEdit } from '../../src/domain/change';
import { withText } from '../../src/domain/edit';
import type { Definition, Union } from '../../src/domain/formats';
import { openProject, type Project } from '../../src/domain/project';
import { checkSchema } from '../../src/domain/schema';
import { SchemaEditor, type Change } from '../../src/domain/schemaEdit';
import { unionFiles, WORKFLOWS } from './union';

// Values of several kinds, and lists with null in them, in the Schema Editor.

const CALL = 'call.udm.json';
const done = (c: Change): FileEdit => { if ('refused' in c) throw new Error(c.refused); return c.edit; };
class Work {
  project: Project;
  constructor(files = unionFiles(WORKFLOWS), readonly path = CALL) { this.project = openProject(files); }
  get editor() { return new SchemaEditor(this.project, this.path); }
  get doc() { return this.project.schemas.find(s => s.path === this.path)!.doc; }
  item(id: string) { const m = this.editor.model; return m.item(m.own(id)!)!; }
  do(change: (e: SchemaEditor) => Change) { const e = done(change(this.editor)); this.project = withText(this.project, e.path, e.text); expect(checkSchema(this.project, this.path).filter(f => f.severity === 'error').map(f => f.message)).toEqual([]); return e; }
  definition(id: string): Definition { return this.doc.definitions.find(d => d.id === id)!; }
  union(field: string): Union { const t = this.item(field).types.at(-1)!.type; if (!('union' in t)) throw new Error('No union'); return t.union; }
}
const plain = () => new Work([{ path: 'a.udm.json', text: JSON.stringify({ udmVersion: '0.1', id: 'udm_a', version: '1', definitions: [
  { id: 'def_a', name: 'A', type: { object: { elements: [
    { id: 'el_t', name: 't', role: 'property', required: true, nullable: false, type: { ref: { definition: 'def_t' } } }, { id: 'el_n', name: 'n', role: 'property', required: true, nullable: false, type: { builtin: 'decimal' } },
    { id: 'el_o', name: 'o', role: 'property', required: true, nullable: false, type: { ref: { definition: 'def_o' } } }, { id: 'el_l', name: 'l', role: 'property', required: true, nullable: false, type: { ref: { definition: 'def_l' } } }] } } },
  { id: 'def_t', type: { builtin: 'string' }, constraints: [{ kind: 'maxLength', value: 5 }] }, { id: 'def_o', type: { object: { elements: [{ id: 'el_x', name: 'x', role: 'property', required: true, nullable: false, type: { builtin: 'string' } }] } } },
  { id: 'def_l', type: { array: { items: { builtin: 'string' } } } }, { id: 'def_code', name: 'Code', type: { builtin: 'string' }, constraints: [{ kind: 'minLength', value: 1 }] },
] }, null, 2) }], 'a.udm.json');
const kinds = (u: Union) => u.options.map(o => o.name);

describe('one kind becomes several', () => {
  test('what was there is the first kind, with its limits, and the file says that it needs version 0.2', () => {
    const w = plain();
    w.do(e => e.setBase(w.item('el_t'), { union: true }));
    expect(w.union('el_t')).toEqual({ kind: 'oneOf', options: [{ id: 'opt_t_string', name: 'string', type: { ref: { definition: 'def_t' } } }, { id: 'opt_t_integer', name: 'integer', type: { builtin: 'integer' } }] });
    expect([w.doc.udmVersion, w.definition('def_t').constraints]).toEqual(['0.2', [{ kind: 'maxLength', value: 5 }]]);
    // Back to one kind, and the file is as old as before.
    w.do(e => e.setBase(w.item('el_t'), { builtin: 'string' }));
    expect([w.doc.udmVersion, w.doc.definitions.some(d => 'union' in d.type)]).toEqual(['0.1', false]);
  });
  test('an object keeps the IDs of its fields', () => {
    const w = plain();
    w.do(e => e.setBase(w.item('el_o'), { union: true }));
    expect(kinds(w.union('el_o'))).toEqual(['object', 'string']);
    expect(w.item('el_x').definition.id).toBe('def_o');
  });
  test('the entries of a list, and a list that is one of the kinds', () => {
    const w = plain();
    w.do(e => e.setBase(w.item('el_l'), { union: true }));
    expect(w.editor.model.typeText(w.item('el_l').element!.type)).toBe('list of (string or integer)');
    w.do(e => e.setList(w.item('opt_l_integer'), true));
    expect(kinds(w.union('el_l'))).toEqual(['string', 'list']);
  });
  test('a reusable definition with a limit', () => {
    const w = plain();
    w.do(e => e.setBase(w.item('def_code'), { union: true }));
    const d = w.definition('def_code');
    expect(['union' in d.type && kinds(d.type.union), d.constraints]).toEqual([['string', 'integer'], undefined]);
    expect(w.doc.definitions.filter(x => x.constraints?.[0].kind === 'minLength')).toHaveLength(1);
    w.do(e => e.setBase(w.item('def_code'), { builtin: 'date' }));
    expect(w.definition('def_code').type).toEqual({ builtin: 'date' });
  });
  test('a new field and a new definition', () => {
    const w = plain(), id = w.do(e => e.addField('def_a', undefined, { name: 'v', base: { union: true }, list: true, required: false, nullable: false, role: 'property' })).select!;
    expect(kinds(w.union(id))).toEqual(['string', 'integer']);
    const made = w.do(e => e.addDefinition({ name: 'Any', base: { union: true }, list: false })).select!;
    expect('union' in w.definition(made).type).toBe(true);
  });
});

describe('the kinds', () => {
  test('one more: it has a type that is not there yet, and its ID stays when it gets another type and name', () => {
    const w = new Work(), id = w.do(e => e.addKind('def_id')).select!;
    expect(w.union('el_id').options.at(-1)).toEqual({ id, name: 'boolean', type: { builtin: 'boolean' } });
    w.do(e => e.setBase(w.item(id), { definition: 'def_mail' }));
    expect(w.union('el_id').options.at(-1)).toEqual({ id, name: 'Mail', type: { ref: { definition: 'def_mail' } } });
    w.do(e => e.setField(id, 'name', 'By mail'));
    w.do(e => e.setBase(w.item(id), { builtin: 'date' }));
    // A name of its own stays.
    expect(w.union('el_id').options.at(-1)).toEqual({ id, name: 'By mail', type: { builtin: 'date' } });
  });
  test('a kind that is called after a definition follows its new name', () => {
    const w = new Work();
    w.do(e => e.setDefinitionName('def_param', 'Argument'));
    expect(kinds(w.union('el_params'))).toEqual(['string', 'Argument', 'list']);
  });
  test('two of one name are told apart', () => {
    const w = new Work(), id = w.do(e => e.addKind('def_id')).select!;
    w.do(e => e.setBase(w.item(id), { builtin: 'date' }));
    expect(kinds(w.union('el_id'))).toEqual(['string', 'number', 'date']);
  });
  test('how many can fit is only changed on purpose', () => {
    const w = new Work();
    w.do(e => e.setKind('def_params', 'anyOf'));
    expect(w.union('el_params').kind).toBe('anyOf');
    expect(w.union('el_id').kind).toBe('types');
  });
  test('removing one asks when a mapping uses it, and two always stay', () => {
    const w = new Work(), r = w.editor.removal(w.item('opt_params_list'));
    expect(r).toMatchObject({ what: 'Remove this kind', edit: { question: { text: expect.stringMatching(/used by the mapping "Call to task"/) } } });
    expect(w.editor.removal(w.item('opt_id_text'))).toEqual({ refused: expect.stringMatching(/needs at least two/) });
  });
  test('a field of an object that is one of the kinds', () => {
    const w = new Work(), room = w.editor.room(w.item('opt_mail'))!;
    expect(room.into.id).toBe('def_mail');
    expect(w.editor.room(w.item('opt_id_text'))).toBeUndefined();
  });
});
test('null in a list', () => {
  const w = plain();
  w.do(e => e.setItems('def_l', 'nullableItems', true));
  expect([w.definition('def_l').type, w.doc.udmVersion]).toEqual([{ array: { items: { builtin: 'string' }, nullableItems: true } }, '0.2']);
  w.do(e => e.setItems('def_l', 'nullableItems', undefined));
  expect([w.definition('def_l').type, w.doc.udmVersion]).toEqual([{ array: { items: { builtin: 'string' } } }, '0.1']);
});
