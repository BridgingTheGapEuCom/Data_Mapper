import { describe, expect, test } from 'vitest';
import { functions } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { integrationRelations, mappingRelations } from '../../src/domain/connections';
import { remove, withText, type Edit, type Place } from '../../src/domain/edit';
import type { Operation } from '../../src/domain/formats';
import { checkUnit, mappingsOf, type Project } from '../../src/domain/project';
import { accept, acceptedOf, acceptNoMore, checkOf, draftOf, emptyDraft, fillAgain, readAs, ruleAt, ruleFunctions, writeRule, type Draft, type RuleAt, type Written } from '../../src/domain/ruleEdit';
import { frozenExamples } from './examples';

const project = frozenExamples();
const place = (id: string, folder = '', p: Project = project): Place => ({ project: p, unit: p.units.find(u => u.folder.includes(folder) && mappingsOf(u).some(m => m.mapping.id === id))!, mapping: id });
const mapping = (p: Place) => mappingsOf(p.unit).find(m => m.mapping.id === p.mapping)!;
const relations = (p: Place) => { const m = mapping(p); return mappingRelations(m.mapping, m.doc.mappings); };
const relation = (p: Place, target: string) => relations(p).findLast(r => r.target === `output/${target}`)!;
const textOf = (p: Place) => p.project.files.get(mapping(p).path)!.text!;
const after = (p: Place, e: Edit) => place(p.mapping!, p.unit.folder, withText(p.project, e.path, e.text));
const at = (p: Place, target: string, own = false): RuleAt => { const r = ruleAt(p, `output/${target}`, own ? relation(p, target) : undefined); if ('refused' in r) throw new Error(r.refused); return r; };
const why = (x: object) => 'refused' in x ? x.refused : 'possible';
const edited = (w: Written) => { if ('refused' in w) throw new Error(w.refused); return w.edit; };
const flat = (list: Operation[]): Operation[] => list.flatMap(o => [o, ...flat([...o.forEach?.operations ?? [], ...o.then ?? [], ...(o.elseIf ?? []).flatMap(b => b.then), ...o.else ?? []])]);
const op = (p: Place, id: string) => flat(mapping(p).mapping.operations).find(o => o.id === id)!;
const plain = (text: string) => text.split('\n').map(l => l.replace(/,$/, ''));
const lost = (a: string, b: string) => { const rest = plain(b); return plain(a).filter(l => { const i = rest.indexOf(l); if (i >= 0) rest.splice(i, 1); return i < 0; }); };

const ORDER = place('map_invoice_body', 'order-to-invoice');
const CURRENCY = 'el_inv_currency';
/** The example with a field that nothing fills. */
const FREE = (() => {
  const { path, doc } = mapping(ORDER), copy = structuredClone(doc) as typeof doc;
  const m = copy.mappings.find(x => x.id === ORDER.mapping)!;
  m.operations = m.operations.filter(o => (o.map?.target ?? o.transform?.target)?.join() !== CURRENCY);
  return after(ORDER, { path, text: JSON.stringify(copy, null, 2), label: '', mapping: ORDER.mapping! });
})();
const currency = { from: 'order', path: ['el_order_currency'] };
const written = (draft: Partial<Draft>, p = FREE, target = CURRENCY) => writeRule(p, at(p, target), { ...emptyDraft(), ...draft });
const made = (draft: Partial<Draft>) => { const e = edited(written(draft)); return op(after(FREE, e), e.operation!); };

test('every rule of the examples goes through the form without changing a byte', () => {
  let n = 0;
  const refused = new Set<string>();
  for (const unit of project.units) for (const { mapping: { id } } of mappingsOf(unit)) {
    const p: Place = { project, unit, mapping: id };
    for (const r of relations(p)) {
      const rule = ruleAt(p, r.target, r);
      if ('refused' in rule) { refused.add(`${r.kind}: ${rule.refused}`); continue; }
      expect(edited(writeRule(p, rule, structuredClone(rule.draft))).text === textOf(p), `${id} ${r.id}`).toBe(true);
      n++;
    }
  }
  expect(n).toBeGreaterThan(90);
  expect([...refused].filter(r => r.startsWith('transform')).every(r => r.includes('reused mapping'))).toBe(true);
  // The same from an integration.
  for (const unit of project.units.filter(u => u.integration)) for (const r of integrationRelations(unit)) {
    const rule = ruleAt({ project, unit }, r.target, r);
    if (!('refused' in rule)) expect(edited(writeRule({ project, unit }, rule, rule.draft)).text).toBe(project.files.get(rule.found.path)!.text);
  }
});

test('every value that an example reads is in the list of what can be read there', () => {
  for (const unit of project.units) for (const { mapping: { id } } of mappingsOf(unit)) {
    const p: Place = { project, unit, mapping: id };
    for (const r of relations(p)) {
      const rule = ruleAt(p, r.target, r);
      if ('refused' in rule) continue;
      const known = new Set(rule.readable.map(x => x.key)), { source, inputs, about } = rule.draft;
      for (const o of [source, ...Object.values(inputs).flat(), ...about.map(a => a.value)]) if (o?.from) expect(known, `${id} ${r.id}`).toContain([o.from, ...o.path ?? []].join('/'));
    }
  }
});

describe('a new rule', () => {
  test('of each sort is written as the format has it', () => {
    expect(made({ kind: 'copy', source: currency })).toEqual({ id: 'op_currency', map: { source: currency, target: [CURRENCY] } });
    expect(made({ kind: 'value', literal: 'EUR', description: ' Always euro ' })).toEqual({ id: 'op_currency', description: 'Always euro', transform: { literal: 'EUR', target: [CURRENCY] } });
    expect(made({ kind: 'words', text: 'Ask finance.', about: [{ name: 'order', value: currency }] })).toEqual({ id: 'op_currency', transform: { instruction: 'Ask finance.', inputs: { order: currency }, target: [CURRENCY] } });
    expect(made({ kind: 'function', function: 'default', inputs: { value: [currency], fallback: [{ literal: 'EUR' }] }, options: { when: ['missing'] } }).transform).toEqual({ function: 'default', inputs: { value: currency, fallback: { literal: 'EUR' } }, when: ['missing'], target: [CURRENCY] });
    expect(made({ kind: 'function', function: 'concat', inputs: { values: [currency, { literal: '!' }] } }).transform).toEqual({ function: 'concat', inputs: { values: [currency, { literal: '!' }] }, target: [CURRENCY] });
    expect(made({ kind: 'function', function: 'lookup', inputs: { value: [currency] }, table: [{ from: 'E', to: 'EUR' }], options: { onNoMatch: { literal: '?' } } }).transform).toEqual({ function: 'lookup', inputs: { value: currency }, table: { E: 'EUR' }, onNoMatch: { literal: '?' }, target: [CURRENCY] });
    expect(made({ kind: 'function', function: 'generate', options: { what: 'uuid' } }).transform).toEqual({ function: 'generate', what: 'uuid', target: [CURRENCY] });
  });

  test('changes nothing else in the file', () => {
    const e = edited(written({ kind: 'value', literal: 'EUR' }));
    expect(lost(textOf(FREE), e.text)).toEqual([]);
  });

  test('says what is missing, and is not written then', () => {
    for (const [draft, says] of [
      [{ kind: 'copy' }, /Choose the field/], [{ kind: 'value' }, /Write the value/], [{ kind: 'words' }, /Write the rule/], [{ kind: 'omit' }, /Write the reason/],
      [{ kind: 'words', text: 'x', about: [{ name: 'a' }] }, /Choose what "a" is/], [{ kind: 'words', text: 'x', about: [{ name: ' ', value: currency }] }, /a name/], [{ kind: 'words', text: 'x', about: [{ name: 'a', value: currency }, { name: 'a', value: currency }] }, /same name/],
      [{ kind: 'function' }, /Choose a function/], [{ kind: 'function', function: 'concat' }, /each value/], [{ kind: 'function', function: 'default', inputs: { value: [currency] } }, /the fallback/],
      [{ kind: 'function', function: 'lookup', inputs: { value: [currency] } }, /at least one pair/], [{ kind: 'function', function: 'lookup', inputs: { value: [currency] }, table: [{ from: 'a', to: '1' }, { from: 'a', to: '2' }] }, /twice/],
      [{ kind: 'function', function: 'formatDate', inputs: { value: [currency] } }, /pattern/], [{ kind: 'function', function: 'generate' }, /generated/],
      // The checker has the last word.
      [{ kind: 'copy', source: { from: 'nobody' } }, /"nobody" is not defined here/],
    ] as [Partial<Draft>, RegExp][]) expect(why(written(draft))).toMatch(says);
  });

  test('that does not fit is written, with a warning', () => {
    const w = written({ kind: 'value', literal: 12 });
    expect('warnings' in w && w.warnings.map(checkOf)).toEqual(['typeMismatch']);
  });

  test('needs a free field and a loop around it', () => {
    expect(why(ruleAt(ORDER, `output/${CURRENCY}`))).toMatch(/already filled/);
    expect(why(ruleAt(ORDER, 'input:order/el_order_currency'))).toMatch(/Only fields of the output/);
    expect(why(ruleAt(ORDER, 'output'))).toMatch(/whole part/);
  });

  test('reads a field that was chosen in a schema by its nearest name', () => {
    expect(readAs(FREE, at(FREE, CURRENCY), 'input:order/el_order_currency')).toEqual({ options: [{ name: 'order.currency', operand: currency }] });
    expect(why(readAs(FREE, at(FREE, CURRENCY), `output/${CURRENCY}`))).toMatch(/has to come from an input/);
  });
});

describe('a calculation', () => {
  const amounts = { from: 'order', path: ['el_order_lines'], as: 'line', collect: { from: 'line', path: ['el_line_quantity'] } };
  const sum: Partial<Draft> = { kind: 'expression', text: ' string(sum(amounts)) ', about: [{ name: 'amounts', value: amounts }] };
  const version = (p: Place) => mapping(p).doc.bmdlVersion;

  test('is written in FEEL, and the file says that it needs the newer format', () => {
    const e = edited(written(sum)), p = after(FREE, e);
    expect(op(p, e.operation!).transform).toEqual({ expression: { language: 'feel', text: 'string(sum(amounts))' }, inputs: { amounts }, target: [CURRENCY] });
    expect([version(FREE), version(p)]).toEqual(['0.1', '0.2']);
    expect(checkUnit(p.project, p.unit).filter(f => f.severity === 'error' || /not checked/.test(f.message) && f.at.operation === e.operation).map(f => f.message)).toEqual([expect.stringMatching(/type/)]);
    // The form shows all of it, and changes nothing by itself.
    const rule = at(p, CURRENCY, true);
    expect(rule.draft).toMatchObject({ kind: 'expression', text: 'string(sum(amounts))', about: sum.about });
    expect(edited(writeRule(p, rule, structuredClone(rule.draft))).text).toBe(textOf(p));
    // Without it, every tool can read the file again.
    const back = after(p, edited(writeRule(p, rule, { ...rule.draft, kind: 'value', literal: 'EUR' })));
    expect(op(back, e.operation!).transform).toEqual({ literal: 'EUR', target: [CURRENCY] });
    expect(version(back)).toBe('0.1');
  });

  test('that is wrong is not written, and says why', () => {
    for (const [draft, says] of [
      [{ text: ' ' }, /Write the calculation/], [{ text: 'string(sum(amounts)' }, /not complete|not correct FEEL/], [{ text: 'total * 2' }, /"total" is not an input/], [{ text: 'today()' }, /"today\(\)" is not possible/], [{ text: '[amounts]' }, /a list, and not one simple value/],
      [{ about: [{ name: 'order-lines', value: amounts }] }, /cannot read the name "order-lines"/], [{ about: [{ name: 'amounts', value: { from: 'order', path: ['el_order_lines'] } }] }, /has to be a simple value or a list of them/],
    ] as [Partial<Draft>, RegExp][]) expect(why(written({ ...sum, ...draft }))).toMatch(says);
  });
});

describe('changing a rule', () => {
  test('keeps its ID and everything around it, also when it becomes another sort of rule', () => {
    const rule = at(ORDER, CURRENCY, true), id = rule.operation!, before = op(ORDER, id);
    const now = after(ORDER, edited(writeRule(ORDER, rule, { ...rule.draft, kind: 'value', literal: 'EUR' })));
    expect(op(now, id)).toEqual({ id, transform: { literal: 'EUR', target: [CURRENCY] } });
    expect(lost(textOf(ORDER), textOf(now)).length).toBeLessThan(6);
    const back = at(now, CURRENCY, true);
    expect(op(after(now, edited(writeRule(now, back, { ...back.draft, kind: 'copy', source: before.map!.source }))), id)).toEqual(before);
  });

  test('drops the notes of another function, and is refused beside something unknown', () => {
    const custom = { id: 'op_x', transform: { function: 'lookup', inputs: { value: currency }, table: { a: 'b' }, onNoMatch: 'error', target: [CURRENCY] } };
    const { path, doc } = mapping(FREE), copy = structuredClone(doc) as typeof doc;
    copy.mappings.find(m => m.id === FREE.mapping)!.operations.push(custom as unknown as Operation);
    const p = after(FREE, { path, text: JSON.stringify(copy, null, 2), label: '', mapping: '' }), rule = at(p, CURRENCY, true);
    expect(edited(writeRule(p, rule, rule.draft)).text).toBe(textOf(p));
    const next = op(after(p, edited(writeRule(p, rule, { ...rule.draft, function: 'default', inputs: { value: [currency], fallback: [{ literal: 'EUR' }] }, options: {}, table: [] }))), 'op_x');
    expect(next).toEqual({ id: 'op_x', transform: { function: 'default', inputs: { value: currency, fallback: { literal: 'EUR' } }, target: [CURRENCY] } });
    Object.assign(custom, { owner: 'me' });
    const q = after(FREE, { path, text: JSON.stringify(copy, null, 2), label: '', mapping: '' });
    expect(writeRule(q, rule, rule.draft)).toEqual({ refused: expect.stringMatching(/only for reading/) });
  });

  test('is refused for a sort of rule that the form does not know', () => {
    expect(draftOf({ id: 'x', transform: { expression: 'a', target: ['b'] } })).toBeUndefined();
    expect(draftOf({ id: 'x', transform: { function: 'custom', target: ['b'] } })).toBeUndefined();
  });
});

test('a field is left out with a reason, which can be changed and taken back', () => {
  const p = after(FREE, edited(written({ kind: 'omit', reason: 'Billing knows it' })));
  expect(mapping(p).mapping.notMapped).toEqual([{ target: [CURRENCY], reason: 'Billing knows it' }]);
  expect(checkUnit(p.project, p.unit).filter(f => f.severity === 'error')).toEqual([]);
  const again = at(p, CURRENCY);
  expect(again.draft).toMatchObject({ kind: 'omit', reason: 'Billing knows it' });
  expect(mapping(after(p, edited(writeRule(p, again, { ...again.draft, reason: 'Fixed' })))).mapping.notMapped).toEqual([{ target: [CURRENCY], reason: 'Fixed' }]);
  // Filling it takes the entry away in the same step.
  const filled = after(p, edited(writeRule(p, again, { ...again.draft, kind: 'value', literal: 'EUR' })));
  expect(mapping(filled).mapping.notMapped).toBeUndefined();
  expect(fillAgain(p, `output/${CURRENCY}`, 'currency')!.text).toBe(textOf(FREE));
  expect(fillAgain(FREE, `output/${CURRENCY}`, 'currency')).toBeUndefined();
});

test('a warning is accepted with a reason, and that is taken back', () => {
  const p = after(FREE, edited(written({ kind: 'value', literal: 12 }))), r = relation(p, CURRENCY), f = checkUnit(p.project, p.unit).find(x => x.at.operation === 'op_currency' && checkOf(x))!;
  expect(why(accept(p, r, f, ' ', ''))).toMatch(/reason/);
  const e = edited(accept(p, r, f, 'Known', 'currency')), now = after(p, e);
  expect(checkUnit(now.project, now.unit).filter(x => x.at.operation === 'op_currency').map(x => x.severity)).toEqual(['accepted']);
  expect(acceptedOf(now, r)).toEqual([{ index: 0, entry: { check: 'typeMismatch', reason: 'Known' } }]);
  expect(acceptNoMore(now, r, 0, 'currency')!.text).toBe(textOf(p));
});

test('the checker knows every function that the form offers', () => {
  for (const f of ruleFunctions) expect(Object.keys(functions)).toContain(f);
});

test('in an integration, a rule is written for the field of a message', () => {
  const unit = project.units.find(u => u.folder.endsWith('customer-integration') && u.integration)!, p: Place = { project, unit };
  const r = integrationRelations(unit).find(x => x.kind === 'map' && !x.conditional && x.target.split('/').length === 3 && !('refused' in ruleAt(p, x.target, x)) && 'edit' in remove(p, x, ''))!, gone = remove(p, r, '') as { edit: Edit };
  const next = withText(project, gone.edit.path, gone.edit.text), now: Place = { project: next, unit: next.units.find(u => u.integration?.path === unit.integration!.path)! };
  const rule = ruleAt(now, r.target) as RuleAt, source = readAs(now, rule, r.sources[0].key) as { options: { operand: object }[] };
  const e = edited(writeRule(now, rule, { ...emptyDraft(), source: source.options[0].operand })), last = withText(next, e.path, e.text), done = last.units.find(u => u.integration?.path === unit.integration!.path)!;
  expect(integrationRelations(done).find(x => x.target === r.target)?.sources).toEqual(r.sources);
});
