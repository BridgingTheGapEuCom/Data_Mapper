import { ALL, type V } from './apis';
import type { Udm } from './updating';

// Each kind of change of a schema "Order", for the tests of named schemas and of contents that are written into an operation.

const kinds = (u: Udm) => u.define({ type: { union: { kind: 'oneOf', options: [{ id: 'o1', name: 'string', type: { builtin: 'string' } }, { id: 'o2', name: 'integer', type: { builtin: 'integer' } }] } } });
/** A change, a message that it makes invalid, and one that stays valid. */
export const WRITTEN: [string, (u: Udm) => void, V[], unknown?, unknown?][] = [
  ['name', u => { u.field('Order/id').name = 'key'; }, ALL, { key: 1 }, { id: 1 }], ['description', u => { u.field('Order/id').description = 'New'; }, ALL], ['required', u => { u.field('Order/id').required = true; }, ALL, {}, { id: 'x' }],
  ['type', u => { u.field('Order/id').type = { builtin: 'integer' }; }, ALL, { id: 'x' }, { id: 1 }], ['length', u => u.limit('Order/id', 'maxLength', 2), ALL, { id: 'xyz' }, { id: 'x' }], ['values', u => u.limit('Order/id', 'enum', ['a']), ALL, { id: 'b' }, { id: 'a' }],
  ['more than', u => u.limit('Order/amount', 'exclusiveMinimum', 5), ALL, { amount: 5 }, { amount: 6 }], ['limit beside a reference', u => u.limit('Order/code', 'maxLength', 2), ALL, { code: 'xyz' }, { code: 'x' }], ['list', u => { u.field('Order/id').type = { array: { items: { builtin: 'string' } } }; }, ALL, { id: 'x' }, { id: ['x'] }],
  ['new field', u => u.add('Order', 'z', { builtin: 'string' }), ALL, { z: 1 }, { z: 'x' }], ['field that goes', u => u.drop('Order/id'), ALL, undefined, { id: 1 }], ['name of a schema', u => { u.named('Line').name = 'Row'; }, ALL, { line: { a: 1 } }, { line: { a: 'x' } }],
  ['new schema', u => { u.all.push({ id: 'def_x', name: 'Extra', type: { object: { elements: [] } } }); u.add('Order', 'extra', u.ref('Extra')); }, ALL, { extra: 1 }, { extra: {} }], ['schema that goes', u => { u.drop('Order/line'); u.doc.definitions = u.all.filter(d => d.name !== 'Line'); }, ALL, undefined, { line: 1 }],
  ['free names', u => { u.object(u.named('Free')).entries = { id: 'e1', key: { id: 'e2', type: { builtin: 'string' } }, value: { id: 'e3', type: { builtin: 'integer' }, nullable: false } }; }, ALL], ['only in responses', u => { u.field('Order/id').access = 'readOnly'; }, ALL],
  ['several kinds', u => { u.field('Order/id').type = kinds(u); }, ['3.0', '3.1'], { id: true }, { id: 1 }], ['deprecated', u => { u.field('Order/id').deprecated = true; }, ['3.0', '3.1']],
  ['null', u => { u.field('Order/id').nullable = true; }, ['3.0', '3.1'], { id: 1 }, { id: null }], ['null of a reference', u => { u.field('Order/line').nullable = true; }, ['3.0', '3.1'], { line: 1 }, { line: null }], ['null in a list', u => { u.field('Order/list').type = { array: { items: { builtin: 'string' }, nullableItems: true } }; }, ['3.0', '3.1'], { list: [1] }, { list: [null] }],
  ['null beside values', u => { u.limit('Order/id', 'enum', ['a']); u.field('Order/id').nullable = true; }, ['3.0', '3.1'], { id: 'b' }, { id: null }], ['null of several kinds', u => { u.field('Order/id').type = kinds(u); u.field('Order/id').nullable = true; }, ['3.0', '3.1'], { id: true }, { id: null }],
  ['one example', u => { u.field('Order/id').examples = ['a']; }, ALL], ['binary', u => { u.field('Order/amount').type = { builtin: 'binary' }; }, ALL, { amount: 1 }, { amount: 'YQ==' }], ['float', u => { u.field('Order/id').type = { builtin: 'float' }; }, ALL, { id: 'x' }, { id: 1.5 }], ['anything, and null', u => { u.field('Order/id').type = { builtin: 'any' }; u.field('Order/id').nullable = true; }, ALL, undefined, { id: null }],
  ['any type', u => { u.field('Order/id').type = { builtin: 'any' }; }, ['3.1'], undefined, { id: 1 }], ['description beside a reference', u => { u.field('Order/line').description = 'New'; }, ALL, { line: 1 }, { line: { a: 'x' } }], ['examples', u => { u.field('Order/id').examples = ['a', 'b']; }, ['3.1']],
];
