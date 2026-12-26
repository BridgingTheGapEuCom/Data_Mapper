import { afterEach, describe, expect, test, vi } from 'vitest';
import { JsonText } from '../../src/domain/convert/jsonText';
import { sha256 } from '../../src/domain/convert/sha256';
import { updateOriginal } from '../../src/domain/convert/update';
import { imported, bytes, textOf, update, Udm } from './updating';

const S = '"$schema": "https://json-schema.org/draft/2020-12/schema"';
const ORDER = `{
  ${S},
  "title": "Order",
  "x-owner": "Sales",
  "type": "object",
  "required": ["number", "qty"],
  "properties": {
    "number":   { "type": "string", "minLength": 1, "x-index": true },
    "qty":      { "$ref": "#/$defs/Quantity", "description": "How many" },
    "price":    { "type": "number", "minimum": 0.50, "multipleOf": 0.01 },
    "state":    { "enum": ["new", "paid"] },
    "note":     { "type": ["string", "null"], "maxLength": 200 },
    "tags":     { "type": "array", "items": { "type": "string", "maxLength": 10 }, "uniqueItems": true },
    "customer": {
      "type": "object",
      "properties": {
        "name": { "type": "string" },
        "mail": { "type": "string", "format": "email" }
      },
      "required": ["name"],
      "additionalProperties": false
    }
  },
  "$defs": {
    "Quantity": { "type": "integer", "minimum": 1, "maximum": 100 },
    "Unused": { "type": "string" }
  }
}
`;
const order = async () => (await imported([{ path: 'order.json', bytes: bytes(ORDER) }]))!;
/** The new text, or why there is none. */
async function result(text: string, change: (u: Udm) => void, more: Parameters<typeof imported>[1] = {}) {
  const i = await imported([{ path: 'order.json', bytes: bytes(text) }], more);
  expect(i, 'it can be imported').toBeDefined();
  const { answer } = await update(i!, change);
  return { text: answer.files && textOf(answer.files[0].bytes), rows: answer.rows, problem: answer.problem, hunks: answer.files?.[0].hunks };
}
const why = (r: { rows: { state: string; reasons: { text: string }[] }[]; problem?: string }) => [...r.problem ? [r.problem] : [], ...r.rows.flatMap(x => x.reasons.map(y => `${x.state}: ${y.text}`))];

describe('one change in UDM is one small change in the original', () => {
  test.each<[string, (u: Udm) => void, [string, string][]]>([
    ['rename a field', u => { u.field('Order/price').name = 'unitPrice'; }, [['"price": ', '"unitPrice": ']]],
    ['rename a required field', u => { u.field('Order/number').name = 'no/1'; }, [['"number": ', '"no/1": '], ['["number",', '["no/1",']]],
    ['two fields exchange their names', u => { u.field('Order/number').name = 'x'; u.field('Order/qty').name = 'number'; u.field('Order/x').name = 'qty'; }, [['"number": ', '"A": '], ['"qty": ', '"number": '], ['"A": ', '"qty": '], ['["number", "qty"]', '["qty", "number"]']]],
    ['rename a field inside', u => { u.field('Order/customer/name').name = 'full'; }, [['"name": {', '"full": {'], ['["name"]', '["full"]']]],
    ['another type', u => { u.field('Order/customer/name').type = { builtin: 'integer' }; }, [['"name": { "type": "string" }', '"name": { "type": "integer" }']]],
    ['a date', u => { u.field('Order/customer/name').type = { builtin: 'date' }; }, [['"name": { "type": "string" }', '"name": { "type": "string", "format": "date" }']]],
    ['a definition instead of a type', u => { u.field('Order/customer/name').type = u.ref('Quantity'); }, [['"name": { "type": "string" }', '"name": { "$ref": "#/$defs/Quantity" }']]],
    ['another definition', u => { u.field('Order/qty').type = u.ref('Unused'); }, [['"$ref": "#/$defs/Quantity"', '"$ref": "#/$defs/Unused"']]],
    ['a type instead of a definition', u => { u.field('Order/qty').type = { builtin: 'string' }; }, [['"$ref": "#/$defs/Quantity"', '"type": "string"']]],
    ['a list', u => { u.field('Order/customer/name').type = u.define({ type: { array: { items: { builtin: 'string' }, minItems: 1 } } }); }, [['"name": { "type": "string" }', '"name": { "type": "array", "items": { "type": "string" }, "minItems": 1 }']]],
    ['required', u => { u.field('Order/price').required = true; }, [['"number", "qty"]', '"number", "qty", "price"]']]],
    ['optional', u => { u.field('Order/number').required = false; }, [['"number", "qty"]', '"qty"]']]],
    ['nothing is required any more', u => { u.field('Order/customer/name').required = false; }, [['\n      "required": ["name"],', '']]],
    ['can be null', u => { u.field('Order/number').nullable = true; }, [['"type": "string", "minLength"', '"type": ["string", "null"], "minLength"']]],
    ['cannot be null', u => { u.field('Order/note').nullable = false; }, [['["string", "null"]', '"string"']]],
    ['a definition or null', u => { u.field('Order/qty').nullable = true; }, [['"$ref": "#/$defs/Quantity"', '"anyOf": [{ "$ref": "#/$defs/Quantity" }, { "type": "null" }]']]],
    ['an allowed value or null', u => { u.field('Order/state').nullable = true; }, [['"paid"]', '"paid", null]']]],
    ['another limit', u => u.limit('Order/note', 'maxLength', 300), [['200', '300']]],
    ['another limit of a definition', u => u.limit('Quantity', 'maximum', 80), [['100', '80']]],
    ['one more limit', u => u.limit('Order/number', 'maxLength', 9), [['"minLength": 1', '"minLength": 1, "maxLength": 9']]],
    ['one limit less', u => u.limit('Order/price', 'minimum', undefined), [[' "minimum": 0.50,', '']]],
    ['a pattern', u => u.limit('Order/number', 'pattern', 'A\\d+'), [['"minLength": 1', '"minLength": 1, "pattern": "^(?:A\\\\d+)$"']]],
    ['one more allowed value', u => u.limit('Order/state', 'enum', ['new', 'paid', 'sent']), [['"paid"]', '"paid", "sent"]']]],
    ['one allowed value less', u => u.limit('Order/state', 'enum', ['paid']), [['"new", ', '']]],
    ['the length of a list', u => u.limit('Order/tags', 'maxItems', 5), [['"maxLength": 10 }, ', '"maxLength": 10 }, "maxItems": 5, ']]],
    ['another description', u => { u.field('Order/qty').description = 'Pieces "each"'; }, [['"How many"', '"Pieces \\"each\\""']]],
    ['a description', u => { u.field('Order/price').description = 'Net'; }, [['0.01 }', '0.01, "description": "Net" }']]],
    ['no description', u => { delete u.field('Order/qty').description; }, [[', "description": "How many"', '']]],
    ['a default', u => { u.field('Order/customer/name').default = 'x'; }, [['"name": { "type": "string" }', '"name": { "type": "string", "default": "x" }']]],
    ['a field goes', u => u.drop('Order/state'), [['    "state":    { "enum": ["new", "paid"] },\n', '']]],
    ['a required field goes', u => u.drop('Order/number'), [['    "number":   { "type": "string", "minLength": 1, "x-index": true },\n', ''], ['"number", ', '']]],
    ['the only fields with something in them go', u => u.drop('Order/customer'), [[/,\n {4}"customer"[^]*?\n {4}\}/.exec(ORDER)![0], '']]],
    ['a new field', u => u.add('Order', 'city', { builtin: 'string' }, { required: true, description: 'Where' }, 'qty'), [['"How many" },', '"How many" },\n    "city": { "type": "string", "description": "Where" },'], ['"qty"]', '"qty", "city"]']]],
    ['a new field at the start', u => u.add('Order/customer', 'id', { builtin: 'integer' }, {}, 'none'), [['"format": "email" }\n', '"format": "email" },\n        "id": { "type": "integer" }\n']]],
    ['a new field with fields', u => u.add('Order/customer', 'at', u.define({ type: { object: { elements: [{ id: 'el_x', name: 'x', role: 'property', required: true, nullable: true, type: { builtin: 'date' } }] } } })), [['"format": "email" }\n', '"format": "email" },\n        "at": {\n          "type": "object",\n          "properties": { "x": { "type": ["string", "null"], "format": "date" } },\n          "required": ["x"]\n        }\n']]],
    ['rename a definition', u => { u.named('Quantity').name = 'Amount of/x'; }, [['"Quantity": {', '"Amount of/x": {'], ['#/$defs/Quantity', '#/$defs/Amount%20of~1x']]],
    ['a new definition', u => { u.field('Order/customer/name').type = u.define({ name: 'Name', type: { builtin: 'string' }, constraints: [{ kind: 'maxLength', value: 9 }] }); }, [['"name": { "type": "string" }', '"name": { "$ref": "#/$defs/Name" }'], ['"Unused": { "type": "string" }', '"Unused": { "type": "string" },\n    "Name": { "type": "string", "maxLength": 9 }']]],
    ['a definition goes', u => { u.doc.definitions = u.all.filter(d => d.name !== 'Unused'); }, [[',\n    "Unused": { "type": "string" }', '']]],
    ['the name of the whole', u => { u.named('Order').name = 'Purchase'; }, [['"title": "Order"', '"title": "Purchase"']]],
  ])('%s', async (_, change, edits) => {
    const r = await result(ORDER, change);
    expect(why(r)).toEqual([]);
    expect(r.text).toBe(edits.reduce((t, [a, b]) => { expect(t).toContain(a); return t.replace(a, () => b); }, ORDER));
  });

  test('no change gives the same bytes, and only UDM knows "sensitive"', async () => {
    const i = await order(), { answer } = await update(i, u => { u.field('Order/number').sensitive = true; });
    expect(answer.rows).toEqual([]);
    expect(answer.files!.map(f => sha256(f.bytes))).toEqual(i.companion.files.map(f => f.sha256));
  });
  test('many changes at once, and their opposites', async () => {
    const r = await result(ORDER, u => { u.field('Order/price').name = 'net'; u.limit('Order/net', 'minimum', 1); u.field('Order/net').required = true; u.field('Order/qty').nullable = true; u.named('Quantity').name = 'Amount'; u.limit('Amount', 'maximum', 50); u.drop('Order/state'); u.add('Order', 'state', { builtin: 'integer' }); });
    expect(why(r)).toEqual([]);
    expect(r.text).toContain('"net":    { "type": "number", "minimum": 1, "multipleOf": 0.01 }');
    expect(r.text).toContain('{ "anyOf": [{ "$ref": "#/$defs/Amount" }, { "type": "null" }], "description": "How many" }');
    expect(r.text).toContain('"Amount": { "type": "integer", "minimum": 1, "maximum": 50 }');
  });
  test('the new text of something that has moved has everything in it', async () => {
    const r = await result(ORDER, u => { u.behind(u.field('Order/customer').type).name = 'Customer'; u.field('Order/customer/name').name = 'full'; });
    expect(why(r)).toEqual([]);
    const v = JSON.parse(r.text!) as { properties: Record<string, unknown>; $defs: Record<string, unknown> };
    expect(v.properties.customer).toEqual({ $ref: '#/$defs/Customer' });
    expect(v.$defs.Customer).toEqual({ type: 'object', properties: { full: { type: 'string' }, mail: { type: 'string', format: 'email' } }, required: ['full'], additionalProperties: false });
    expect(r.hunks!.length).toBeGreaterThan(1);
  });
});

const with_ = (properties: object, more: object = {}, schema = 'https://json-schema.org/draft/2020-12/schema') => JSON.stringify({ $schema: schema, title: 'Order', type: 'object', properties, ...more }, null, 2);
const T = { type: 'string' }, N = { type: 'number' };
describe('what stands against a change', () => {
  test.each<[string, string, (u: Udm) => void, string, Parameters<typeof imported>[1]?]>([
    ['a rule of the old type', with_({ a: { type: 'number', multipleOf: 0.05 } }), u => { u.field('Order/a').type = { builtin: 'string' }; }, 'conflict: The original has the rule "multipleOf", which only makes sense for a number'],
        ['a rule for lists', with_({ a: { type: 'array', items: T, contains: { const: 'x' } } }), u => { u.field('Order/a').type = { builtin: 'string' }; u.tidy(); }, 'conflict: The original has the rule "contains", which only makes sense for a list'],
    ['a condition about the type', with_({ a: N, b: T }, { if: { properties: { a: { minimum: 5 } } }, then: { required: ['b'] } }), u => { u.field('Order/a').type = { builtin: 'string' }; }, 'conflict: A condition of the original also has a rule for it ("minimum")'],
    ['a condition names what goes', with_({ a: N, b: T }, { if: { properties: { a: { minimum: 5 } } }, then: { required: ['b'] } }), u => u.drop('Order/b'), 'conflict: A condition of the original names it'],
    ['another rule names what goes', with_({ a: N, b: T }, { dependentRequired: { a: ['b'] } }), u => u.drop('Order/b'), 'conflict: "dependentRequired" in the original names it'],
    ['a deeper rule names what goes', with_({ a: N, b: T }, { dependentSchemas: { a: { required: ['b'] } } }), u => u.drop('Order/b'), 'conflict: A condition of the original names it'],
    ['names that fit a pattern', with_({ a: T }, { patternProperties: { '^x-': N } }), u => { u.field('Order/a').name = 'x-a'; }, 'conflict: The original has rules for all names that fit "^x-"'],
    ['a rule for names', with_({ a: T }, { propertyNames: { maxLength: 3 } }), u => { u.field('Order/a').name = 'long name'; }, 'conflict: The original has a rule for the names of the fields'],
    ['a new field beside a closed part', with_({ a: T }, { allOf: [{ properties: { a: {} }, additionalProperties: false }] }), u => u.add('Order', 'b', { builtin: 'string' }), 'conflict: Another part of the original does not allow more fields'],
    ['a name that the import has left out', with_({ a: T, b: false }), u => { u.field('Order/a').name = 'b'; }, 'conflict: The original has something else that is called "b" here'],
    ['a shared part', JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', $defs: { Base: { type: 'object', properties: { id: T } }, A: { allOf: [{ $ref: '#/$defs/Base' }], properties: { x: T } }, B: { allOf: [{ $ref: '#/$defs/Base' }], properties: { y: T } } } }), u => { u.field('A/id').name = 'key'; }, 'conflict: The same place of the original is used in 2 other places too, which would change as well'],
    ['a type that something else uses', with_({ q: { $ref: '#/$defs/Q' } }, { $defs: { Q: { type: 'integer', maximum: 5 }, Invoice: { type: 'object', properties: { n: { $ref: '#/$defs/Q' } } } } }), u => u.limit('Q', 'maximum', 9), 'conflict: The same place of the original is used by "Invoice" too, which was not imported', { chosen: [''] }],
    ['several alternatives', with_({ a: { anyOf: [{ type: 'string', maxLength: 5 }, { type: 'string', pattern: '^A' }] } }), u => { u.field('Order/a').type = { builtin: 'integer' }; }, 'unsupported: The original has several alternatives for it, and UDM does not say which one is meant'],
    ['float', ORDER, u => { u.field('Order/price').type = { builtin: 'float' }; }, 'unsupported: JSON Schema does not tell "float" from other numbers. Use "decimal".'],
    ['what an alternative is recognized by goes', with_({ a: T, b: T }, { oneOf: [{ required: ['a'] }, {}] }), u => u.drop('Order/a'), 'conflict: Exactly one of several alternatives of the original has to fit. It cannot be shown that a message never fits two of them, so messages of another alternative could be allowed or refused by this change'],
    ['the same for one or more alternatives', with_({ a: T, b: T }, { anyOf: [{ required: ['a'] }, { required: ['b'] }] }), u => u.drop('Order/a'), 'unsupported: With this change, reading the original again gives something else: Order / b is optional now. So the original has a rule here that is not followed yet'],
    ['a field that tells alternatives apart goes', with_({}, { properties: undefined, oneOf: [{ type: 'object', properties: { k: { const: 'x' }, a: T } }, { type: 'object', properties: { k: { const: 'y' }, b: T } }] }), u => u.drop('Order/k'), 'conflict: Exactly one of several alternatives of the original has to fit. It cannot be shown that a message never fits two of them, so messages of another alternative could be allowed or refused by this change'],
    ['a limit of the old type that the editor has kept', ORDER, u => { u.behind(u.field('Order/number').type).type = { builtin: 'integer' }; }, 'conflict: The limit "minLength" in the schema does not fit the type "integer". Take it out there'],
    ['a default of the old type', with_({ a: { type: 'string', default: 'x' } }), u => { u.field('Order/a').type = { builtin: 'integer' }; }, 'conflict: The default "x" does not fit the type "integer"'],
    ['a role of XML', ORDER, u => { u.field('Order/price').role = 'attribute'; }, 'unsupported: JSON Schema has no attribute'],
    ['a definition that is still used', with_({ a: { $ref: '#/$defs/A' }, b: { not: { $ref: '#/$defs/B' } } }, { $defs: { A: T, B: N } }), u => { u.doc.definitions = u.all.filter(d => d.name !== 'B'); }, 'conflict: "Order / b"'],
  ])('%s', async (_, text, change, reason, more) => {
    const r = await result(text, change, more);
    expect(r.text).toBeUndefined();
    if (reason.includes('"Order / b"')) expect(why(r).length).toBeGreaterThan(0); else expect(why(r)).toContain(reason);
  });
});

// Since alternatives are read as "one of several", their fields are in a rule of UDM. The import stays as exact as it is:
// what can be written safely is written, and everything else is refused with its reason.
describe('fields of alternatives', () => {
  const S0 = 'https://json-schema.org/draft/2020-12/schema', part = (properties: object, required: string[], more: object = {}) => ({ type: 'object', properties, required, ...more }), only = { additionalProperties: false };
  const CLOSED = { $schema: S0, title: 'Pay', oneOf: [part({ iban: T, bic: T }, ['iban'], only), part({ card: T, expires: T, code: T }, ['card', 'expires'], { ...only, 'x-kept': 1 }), part({ cash: N }, ['cash'], only)] };
  const OPEN = { $schema: S0, title: 'Pay', type: 'object', properties: { amount: N }, oneOf: [part({ iban: T, bic: T }, ['iban']), part({ card: T, expires: T }, ['card'], { 'x-kept': 1 })] };
  const PLAIN = { $schema: S0, title: 'Pay', type: 'object', properties: { a: T, b: T, c: T }, oneOf: [{ required: ['a'] }, { required: ['b'] }, { required: ['c'] }] };
  const REFS = { $schema: S0, title: 'Pay', type: 'object', oneOf: [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/B' }], $defs: { A: part({ a: T, note: T }, ['a'], only), B: part({ b: T, b2: T, note: T }, ['b'], only) } };
  type Alternatives = { oneOf: Record<string, any>[] } & Record<string, any>;
  test.each<[string, object, (u: Udm) => void, (s: Alternatives) => void]>([
    ['an optional field goes', CLOSED, u => u.drop('Pay/bic'), s => { delete s.oneOf[0].properties.bic; }],
    ['a required one goes, and another one is still required', CLOSED, u => u.drop('Pay/card'), s => { delete s.oneOf[1].properties.card; s.oneOf[1].required = ['expires']; }],
    ['another one is required instead', CLOSED, u => { u.field('Pay/bic').required = true; u.drop('Pay/iban'); }, s => { delete s.oneOf[0].properties.iban; s.oneOf[0].required = ['bic']; }],
    ['all fields of the last alternative go', CLOSED, u => u.drop('Pay/cash'), s => { s.oneOf.splice(2, 1); }],
    ['all fields of the first one go, and others change', CLOSED, u => { u.drop('Pay/iban', 'Pay/bic'); u.field('Pay/cash').name = 'coins'; u.field('Pay/code').required = true; }, s => { s.oneOf.splice(0, 1); s.oneOf[0].required.push('code'); s.oneOf[1] = part({ coins: N }, ['coins'], only); }],
    ['only one alternative is left', CLOSED, u => u.drop('Pay/iban', 'Pay/bic', 'Pay/cash'), s => { s.oneOf = [s.oneOf[1]]; }],
    ['no alternative is left', OPEN, u => u.drop('Pay/iban', 'Pay/bic', 'Pay/card', 'Pay/expires'), s => { delete (s as Partial<Alternatives>).oneOf; }],
    ['an optional field becomes required', CLOSED, u => { u.field('Pay/bic').required = true; }, s => { s.oneOf[0].required.push('bic'); }],
    ['one of two required fields becomes optional', CLOSED, u => { u.field('Pay/expires').required = false; }, s => { s.oneOf[1].required = ['card']; }],
    ['an alternative that allows other fields goes', OPEN, u => u.drop('Pay/card', 'Pay/expires'), s => { s.oneOf.splice(1, 1); }],
    ['an alternative that only names a field goes', PLAIN, u => u.drop('Pay/b'), s => { delete s.properties.b; s.oneOf.splice(1, 1); }],
    ['an alternative in a definition goes, and the definition stays', REFS, u => u.drop('Pay/b', 'Pay/b2'), s => { s.oneOf.splice(1, 1); }],
  ])('written: %s', async (_, schema, change, expected) => {
    const want = structuredClone(schema) as Alternatives, r = await result(JSON.stringify(schema, null, 2), change);
    expected(want);
    expect(why(r)).toEqual([]);
    expect(JSON.parse(r.text!)).toEqual(want);
  });
  test.each<[string, object, (u: Udm) => void, string]>([
    ['the only required field goes', CLOSED, u => u.drop('Pay/iban'), 'unsupported: Without it, nothing tells this alternative of the original from the others. Make another field of it required first (bic), or remove this field too'],
    ['the only required field becomes optional', CLOSED, u => { u.field('Pay/iban').required = false; }, 'unsupported: Nothing else in its alternative of the original is required, and this is what tells the alternatives apart. The field is only there if its alternative is used, so other messages do not need it'],
    ['an optional field that keeps two alternatives apart goes', OPEN, u => u.drop('Pay/expires'), 'conflict: Exactly one of several alternatives of the original has to fit. It cannot be shown that a message never fits two of them, so messages of another alternative could be allowed or refused by this change'],
    ['the rule itself goes', CLOSED, u => { delete u.object(u.named('Pay')).composition; }, 'unsupported: Which of its fields belong together ("one of several") cannot be changed in the original yet'],
    ['the alternative has something that others refer to', { ...CLOSED, $defs: { X: { $ref: '#/oneOf/2/properties/cash' } } }, u => u.drop('Pay/cash'), 'conflict: The definition "cash" is inside of it in the original'],
  ])('refused: %s', async (_, schema, change, reason) => {
    const r = await result(JSON.stringify(schema, null, 2), change);
    expect(r.text).toBeUndefined();
    expect(why(r), why(r).join('\n')).toContain(reason);
    // The original stays as it is, and the change can be taken back.
    expect(r.rows.some(x => x.state !== 'updated' && x.options?.some(o => o.choice === 'undo'))).toBe(true);
  });
});

describe('what goes with a change', () => {
  test('a rename also changes the rules that are understood', async () => {
    const text = with_({ a: N, b: T, c: { $ref: '#/properties/a' } }, { required: ['a'], dependentRequired: { a: ['b'], b: ['a'] }, dependentSchemas: { a: { required: ['b'] } }, if: { properties: { a: { minimum: 5 } }, required: ['a'] }, then: { required: ['b'] }, 'x-index': ['a'] });
    const r = await result(text, u => { u.field('Order/a').name = 'A/1'; });
    expect(why(r)).toEqual([]);
    expect(JSON.parse(r.text!)).toMatchObject({ properties: { 'A/1': N, b: T, c: { $ref: '#/properties/A~11' } }, required: ['A/1'], dependentRequired: { 'A/1': ['b'], b: ['A/1'] }, dependentSchemas: { 'A/1': { required: ['b'] } }, if: { properties: { 'A/1': { minimum: 5 } }, required: ['A/1'] }, 'x-index': ['a'] });
    expect(r.rows[0].notes).toContain('"x-index" in the original contains the text "a". It was not changed.');
  });
  test('a condition further out that leads into the object', async () => {
    const r = await result(with_({ in: { type: 'object', properties: { a: T } }, b: T }, { if: { properties: { in: { properties: { a: { const: 'x' } } } } }, then: { required: ['b'] } }), u => { u.field('Order/in/a').name = 'z'; });
    expect(why(r)).toEqual([]);
    expect(JSON.parse(r.text!).if).toEqual({ properties: { in: { properties: { z: { const: 'x' } } } } });
  });
  test('a shared part changes when all want the same', async () => {
    const text = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', $defs: { Base: { type: 'object', properties: { id: T } }, A: { allOf: [{ $ref: '#/$defs/Base' }], properties: { x: T } } } });
    const r = await result(text, u => { u.field('A/id').name = 'key'; u.field('Base/id').name = 'key'; });
    expect(why(r)).toEqual([]);
    expect(r.text).toBe(text.replace('"id"', '"key"'));
  });
  test('a field that all alternatives have changes in all of them', async () => {
    const text = with_({}, { properties: undefined, oneOf: [{ type: 'object', properties: { id: T, a: T } }, { type: 'object', properties: { id: T, b: T } }] });
    const r = await result(text, u => { u.field('Order/id').name = 'key'; u.field('Order/key').type = { builtin: 'integer' }; });
    expect(why(r)).toEqual([]);
    expect(r.text).toBe(text.replaceAll('"id": {\n          "type": "string"', '"key": {\n          "type": "integer"'));
  });
  test('all that are stricter give way, and one is enough to be stricter', async () => {
    const text = with_({ a: { type: 'number', maximum: 80, allOf: [{ maximum: 50 }, { exclusiveMaximum: 60 }] } }), of = async (v: number) => { const r = await result(text, u => u.limit('Order/a', 'maximum', v)); expect(why(r)).toEqual([]); return (JSON.parse(r.text!) as { properties: { a: unknown } }).properties.a; };
    expect(await of(70)).toEqual({ type: 'number', maximum: 80, allOf: [{ maximum: 70 }, { exclusiveMaximum: 60 }] });
    expect(await of(40)).toEqual({ type: 'number', maximum: 80, allOf: [{ maximum: 40 }, { exclusiveMaximum: 60 }] });
  });
  test('a limit for one use stands beside the reference, and the definition stays', async () => {
    const plan = (u: Udm) => u.limit2(u.field('Order/qty'), 'maximum', 5), a = await result(ORDER, plan);
    expect(why(a)).toEqual([]);
    expect(a.text).toBe(ORDER.replace('"#/$defs/Quantity",', '"#/$defs/Quantity",').replace('"How many" }', '"How many", "maximum": 5 }'));
    const seven = with_({ qty: { $ref: '#/definitions/Q' }, b: T }, { definitions: { Q: { type: 'integer', maximum: 9 } } }, 'http://json-schema.org/draft-07/schema#'), b = await result(seven, plan);
    expect(why(b)).toEqual([]);
    expect(JSON.parse(b.text!)).toMatchObject({ properties: { qty: { allOf: [{ $ref: '#/definitions/Q' }, { maximum: 5 }] } }, definitions: { Q: { type: 'integer', maximum: 9 } } });
  });
  test('each draft in its own way', async () => {
    const four = 'http://json-schema.org/draft-04/schema#', seven = 'http://json-schema.org/draft-07/schema#';
    const a = await result(with_({ a: { type: 'number', minimum: 5, exclusiveMinimum: true } }, { id: 'http://x.test/o' }, four), u => { u.limit('Order/a', 'minimum', 3); u.field('Order/a').type = u.define({ name: 'New', type: u.field('Order/a').type }); });
    expect(why(a).length + Number(a.text !== undefined)).toBeGreaterThan(0);
    const b = await result(with_({ a: { type: 'number', minimum: 5, exclusiveMinimum: true } }, {}, four), u => { u.limit('Order/a', 'minimum', 3); u.limit('Order/a', 'exclusiveMinimum', undefined); u.add('Order', 'b', u.define({ name: 'New', type: { builtin: 'string' } })); });
    expect(why(b)).toEqual([]);
    expect(JSON.parse(b.text!)).toMatchObject({ properties: { a: { type: 'number', minimum: 3 }, b: { $ref: '#/definitions/New' } }, definitions: { New: T } });
    expect(JSON.parse(b.text!).properties.a).not.toHaveProperty('exclusiveMinimum');
    const c = await result(with_({ a: { $ref: '#/definitions/A', maxLength: 1 } }, { definitions: { A: T } }, seven), u => { u.field('Order/a').nullable = true; });
    expect(why(c)).toEqual(['unsupported: Rules beside "$ref" have no effect in this draft. They would have one afterwards.']);
  });
  test('several files, and only the ones that are concerned', async () => {
    const files = [{ path: 'a/order.json', bytes: bytes(with_({ q: { $ref: '../b/types.json#/$defs/Q' }, r: { $ref: '../b/types.json#/$defs/R' } })) }, { path: 'b/types.json', bytes: bytes(`{\r\n\t${S},\r\n\t"$defs": { "Q": { "type": "integer" }, "R": { "$ref": "#/$defs/Q" } }\r\n}`) }];
    const i = (await imported(files))!, a = (await update(i, u => { u.named('Q').name = 'Qty'; })).answer, b = (await update(i, u => u.limit('Q', 'maximum', 5))).answer, c = (await update(i, u => { u.add('Order', 'n', u.ref('R')); })).answer;
    expect(a.rows.map(r => r.reasons)).toEqual([[]]);
    expect(a.files!.map(f => textOf(f.bytes))).toEqual([textOf(files[0].bytes).replace('Q"', 'Qty"'), textOf(files[1].bytes).replace('"Q": {', '"Qty": {').replace('$defs/Q"', '$defs/Qty"')]);
    expect([b.files![0].hunks, b.files![0].bytes, textOf(b.files![1].bytes)]).toEqual([undefined, files[0].bytes, textOf(files[1].bytes).replace('"integer"', '"integer", "maximum": 5')]);
    expect(textOf(c.files![0].bytes)).toContain('"$ref": "../b/types.json#/$defs/R"\n    },\n    "n": {');
  });
  test('the encoding stays, and long numbers that nobody touched too', async () => {
    const text = with_({ a: T, b: N }).replace('"number"', '"number", "maximum": 12345678901234567890.10');
    for (const [mark, make] of [[[0xFF, 0xFE], 'utf16le'], [[0xEF, 0xBB, 0xBF], 'utf8'], [[], 'utf8']] as [number[], BufferEncoding][]) {
      const i = (await imported([{ path: 'order.json', bytes: new Uint8Array([...mark, ...Buffer.from(text, make)]) }]))!, { answer } = await update(i, u => { u.field('Order/a').name = 'ą'; });
      expect(answer.rows.flatMap(r => r.reasons)).toEqual([]);
      expect([...answer.files![0].bytes]).toEqual([...mark, ...Buffer.from(text.replace('"a"', '"ą"'), make)]);
    }
  });
  test('other formats are refused for now', async () => {
    const xsd = (await imported([{ path: 'o.xsd', bytes: bytes('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="O"><xs:complexType><xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence></xs:complexType></xs:element></xs:schema>') }]))!, b = (await update(xsd, u => { u.field('O/a').name = 'b'; })).answer;
    expect([b.files, b.rows[0].reasons[0].text]).toEqual([undefined, 'Writing changes into this format is not possible yet']);
  });
});

test('many changes in a large schema', async () => {
  const n = 2000, $defs = Object.fromEntries(Array.from({ length: n }, (_, i) => [`T${i}`, { type: 'object', required: ['a'], properties: { a: { type: 'string' }, b: { $ref: `#/$defs/T${(i * 7) % n}` } } }]));
  const i = (await imported([{ path: 'a.json', bytes: bytes(JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', $defs }, null, 2)) }]))!, start = performance.now();
  const { answer } = await update(i, u => { for (let k = 0; k < 100; k++) { u.field(`T${k}/a`).name = 'z'; u.named(`T${k + 500}`).name = `N${k}`; } });
  expect([answer.rows.length, answer.rows.flatMap(r => r.reasons), answer.files?.length]).toEqual([200, [], 1]);
  expect(performance.now() - start).toBeLessThan(10_000);
}, 20_000);

describe('the check of the result', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const write = JsonText.prototype.write; // eslint-disable-line @typescript-eslint/unbound-method
  test('a text that does not say what was planned is not given out', async () => {
    vi.spyOn(JsonText.prototype, 'write').mockImplementation(function (this: JsonText) { const w = write.call(this); return { ...w, text: w.text.replace('"x-owner": "Sales"', '"x-owner": "sales"') }; });
    const r = await result(ORDER, u => { u.field('Order/price').name = 'net'; });
    expect([r.text, r.problem]).toEqual([undefined, expect.stringContaining('The result was checked')]);
  });
  test('a space that changes somewhere else is noticed', async () => {
    vi.spyOn(JsonText.prototype, 'write').mockImplementation(function (this: JsonText) { const w = write.call(this); return { ...w, text: w.text.replace('"number":   {', '"number": {') }; });
    const r = await result(ORDER, u => { u.field('Order/price').name = 'net'; });
    expect([r.text, r.problem]).toEqual([undefined, expect.stringContaining('a place that nobody wanted to change is different')]);
  });
  test('a plan that gives another UDM is not given out', async () => {
    vi.spyOn(JsonText.prototype, 'write').mockImplementation(function (this: JsonText) { const w = write.call(this), text = w.text.replace('"minimum": 1,', '"minimum": 2,'); return { text, value: JSON.parse(text) as unknown }; });
    const r = await result(ORDER, u => { u.field('Order/price').name = 'net'; });
    expect(r.text).toBeUndefined();
    expect(why(r).join()).toContain('reading the original again gives something else');
  });
  test('a result that nobody could use is refused with its reason', async () => {
    const r = await result(ORDER, u => u.limit('Quantity', 'minimum', 500));
    expect(r.text).toBeUndefined();
    expect(r.problem).toBeUndefined();
    expect(why(r).join()).toMatch(/^conflict: With this change, the original could not be imported any more: .*contradict/);
  });
  test('a change and its opposite give the same bytes', async () => {
    const both: [(u: Udm) => void, (u: Udm) => void][] = [
      [u => { u.field('Order/price').name = 'net'; }, u => { u.field('Order/net').name = 'price'; }],
      [u => { u.field('Order/customer/name').name = 'full'; }, u => { u.field('Order/customer/full').name = 'name'; }],
      [u => { u.field('Order/note').nullable = false; }, u => { u.field('Order/note').nullable = true; }],
      [u => u.limit('Order/note', 'maxLength', 3), u => u.limit('Order/note', 'maxLength', 200)],
      [u => { u.field('Order/qty').description = 'x'; }, u => { u.field('Order/qty').description = 'How many'; }],
      [u => { u.named('Quantity').name = 'Amount'; }, u => { u.named('Amount').name = 'Quantity'; }],
      [u => { u.field('Order/qty').required = false; }, u => { u.field('Order/qty').required = true; }],
      [u => { u.field('Order/customer/name').type = { builtin: 'integer' }; }, u => { u.field('Order/customer/name').type = { builtin: 'string' }; }],
    ];
    for (const [there, back] of both) {
      const a = await result(ORDER, there);
      expect(why(a)).toEqual([]);
      expect(a.text).not.toBe(ORDER);
      const b = await result(a.text!, back);
      expect(why(b)).toEqual([]);
      expect(b.text).toBe(ORDER);
    }
  });
});

describe('the only field that uses another file', () => {
  const main = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Run', type: 'object', properties: { at: { $ref: './Time.json' }, ok: { type: 'boolean' } } }, null, 1), time = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Time', type: 'object', 'x-own': 1.50, properties: { seconds: { type: 'integer' } } }, null, 1);
  test.each<[string, (u: Udm) => void, (o: string) => string]>([
    ['is removed', u => { u.drop('Run/at'); }, o => o.replace(' "at": {\n   "$ref": "./Time.json"\n  },\n ', '')],
    ['gets another type', u => { u.field('Run/at').type = { builtin: 'string' }; }, o => o.replace('"$ref": "./Time.json"', '"type": "string"')],
  ])('%s: the other file stays as it is, and is given out too', async (_, change, want) => {
    const i = (await imported([{ path: 'run.json', bytes: bytes(main) }, { path: 'Time.json', bytes: bytes(time) }]))!, u = new Udm(i.doc);
    change(u);
    const r = await updateOriginal({ doc: u.doc, companion: i.companion, files: i.files });
    expect([r.problem, r.rows.filter(x => x.state !== 'updated')]).toEqual([undefined, []]);
    expect(JSON.parse(textOf(r.files![0].bytes))).toEqual(JSON.parse(want(main)));
    expect(textOf(r.files![1].bytes)).toBe(time);
  });
  test('a change in the file that nothing uses any more is refused with this reason', async () => {
    const i = (await imported([{ path: 'run.json', bytes: bytes(main) }, { path: 'Time.json', bytes: bytes(time) }]))!, u = new Udm(i.doc);
    u.field('Time/seconds').name = 'millis';
    u.drop('Run/at');
    const r = await updateOriginal({ doc: u.doc, companion: i.companion, files: i.files });
    expect([r.files, r.problem, r.rows.filter(x => x.state !== 'updated').map(x => x.reasons[0].text)]).toEqual([undefined, undefined, [expect.stringMatching(/^Nothing in the original refers to .*Time\.json any more/)]]);
  });
});
