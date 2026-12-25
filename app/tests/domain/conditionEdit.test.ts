import { expect, test } from 'vitest';
import { conditionAt, conditionsAround, removeCondition, writeCondition, type ConditionAt } from '../../src/domain/conditionEdit';
import { mappingRelations, type Relation } from '../../src/domain/connections';
import { remove, withText, type Edit, type Place } from '../../src/domain/edit';
import type { Condition, Operation } from '../../src/domain/formats';
import { checkUnit, mappingsOf, type Project } from '../../src/domain/project';
import { emptyDraft, ruleAt, writeRule, type Draft, type RuleAt, type Written } from '../../src/domain/ruleEdit';
import { conditionOf, emptyTest, testOf, type TestDraft } from '../../src/domain/tests';
import { frozenExamples } from './examples';

const project = frozenExamples();
const place = (id: string, folder = '', p: Project = project): Place => ({ project: p, unit: p.units.find(u => u.folder.includes(folder) && mappingsOf(u).some(m => m.mapping.id === id))!, mapping: id });
const mapping = (p: Place) => mappingsOf(p.unit).find(m => m.mapping.id === p.mapping)!;
const relations = (p: Place) => { const m = mapping(p); return mappingRelations(m.mapping, m.doc.mappings); };
const relation = (p: Place, target: string) => relations(p).findLast(r => r.target === `output/${target}`)!;
const textOf = (p: Place) => p.project.files.get(mapping(p).path)!.text!;
const after = (p: Place, e: Edit) => place(p.mapping!, p.unit.folder, withText(p.project, e.path, e.text));
const edited = (w: Written) => { if ('refused' in w) throw new Error(w.refused); return w.edit; };
const got = <T extends object>(x: T | { refused: string }): T => { if ('refused' in x) throw new Error(x.refused as string); return x as T; };
const why = (x: object) => 'refused' in x ? x.refused : 'possible';
const ifs = (p: Place) => mapping(p).mapping.operations.filter(o => o.if);
const errors = (p: Place) => checkUnit(p.project, p.unit).filter(f => f.severity === 'error');

const ORDER = place('map_invoice_body', 'order-to-invoice'), CURRENCY = 'el_inv_currency', DATE = 'el_inv_order_date';
const euro: TestDraft = { ...emptyTest('equals'), left: { from: 'order', path: ['el_order_currency'] }, right: { literal: 'E' } }, isEuro: Condition = { equals: [euro.left, euro.right] };
/** The example without a rule for the currency. */
const FREE = after(ORDER, (remove(ORDER, relation(ORDER, CURRENCY), '') as { edit: Edit }).edit);
const rule = (p: Place, draft: Partial<Draft>, target = CURRENCY) => writeRule(p, got<RuleAt>(ruleAt(p, `output/${target}`)), { ...emptyDraft('value'), literal: 'EUR', ...draft });
const add = (p: Place, draft: Partial<Draft>, target = CURRENCY) => after(p, edited(rule(p, draft, target)));
const caseOf = (p: Place, label: string, target = CURRENCY) => got<RuleAt>(ruleAt(p, `output/${target}`)).cases.find(c => c.label === label)!.key;
const FIRST = add(FREE, { when: 'new', test: euro }), IF = 'if order.currency = "E"';

test('every test of the examples goes through the editor without changing a byte', () => {
  let n = 0;
  for (const unit of project.units) for (const { mapping: { id } } of mappingsOf(unit)) {
    const p: Place = { project, unit, mapping: id };
    for (const r of relations(p)) for (const c of conditionsAround(p, r) ?? []) {
      const at = got<ConditionAt>(conditionAt(p, r, c.id));
      expect(edited(writeCondition(p, at, structuredClone(at.draft))).text === textOf(p), `${id} ${c.id}`).toBe(true);
      n++;
    }
  }
  expect(n).toBeGreaterThan(10);
});

test('tests in words, groups and nested groups stay as they are written', () => {
  const o = { from: 'a' }, all: Condition[] = [{ and: [{ exists: o }, { or: [isEuro, { instruction: 'Is it new?', inputs: { a: o } }, { notExists: o }] }] }, { instruction: 'x' }, { instruction: 'x', inputs: {} }];
  for (const c of all) expect(JSON.stringify(conditionOf(testOf(c)!, c))).toBe(JSON.stringify(c));
  // What the editor does not know is not opened.
  for (const c of [{ matches: [o, o] }, { equals: [o] }, { equals: [o, o], exists: o }, { and: [{ matches: 1 }, isEuro] }, { instruction: 'x', note: 'y' }, {}]) expect(testOf(c)).toBeUndefined();
});

test('a new rule with a condition of its own, and then for the other cases', () => {
  expect(ifs(FIRST)).toEqual([{ id: 'op_currency_condition', if: isEuro, then: [{ id: 'op_currency', transform: { literal: 'EUR', target: [CURRENCY] } }] }]);
  // Always is not possible any more, and only what is not filled is offered.
  const at = got<RuleAt>(ruleAt(FIRST, `output/${CURRENCY}`));
  expect(at).toMatchObject({ partly: true, cases: [{ label: `${IF}: otherwise` }, { label: `${IF}: otherwise when…`, test: true }] });
  expect(why(rule(FIRST, {}))).toMatch(/Choose when/);
  const other = add(FIRST, { literal: 'USD', when: caseOf(FIRST, `${IF}: otherwise`) });
  expect(ifs(other)[0].else).toEqual([{ id: 'op_currency_2', transform: { literal: 'USD', target: [CURRENCY] } }]);
  // A branch between the two says for which fields the last one then applies less often.
  const next = got<RuleAt>(ruleAt(other, `output/${CURRENCY}`)).cases;
  expect(next).toEqual([{ key: `next:op_currency_condition::${IF}`, label: `${IF}: otherwise when…`, test: true, fewer: ['currency'] }]);
  const three = add(other, { literal: 'GBP', when: next[0].key, test: { ...euro, right: { literal: 'P' } } });
  expect(ifs(three)[0].elseIf).toEqual([{ if: { equals: [euro.left, { literal: 'P' }] }, then: [{ id: 'op_currency_3', transform: { literal: 'GBP', target: [CURRENCY] } }] }]);
  expect(Object.keys(ifs(three)[0])).toEqual(['id', 'if', 'then', 'elseIf', 'else']);
  expect(errors(three)).toEqual([]);
});

test('another field joins a branch that is there', () => {
  const p = after(FIRST, (remove(FIRST, relation(FIRST, DATE), '') as { edit: Edit }).edit), now = add(p, { kind: 'copy', source: { from: 'order', path: ['el_order_date'] }, when: caseOf(p, IF, DATE) }, DATE);
  expect(ifs(now)[0].then!.map(o => o.id)).toEqual(['op_currency', 'op_order_date']);
  expect(conditionsAround(now, relation(now, DATE))).toEqual([{ id: 'op_currency_condition', fields: ['currency', 'orderDate'], single: true }]);
  // Without the condition, both always apply.
  const kept = after(now, edited(removeCondition(now, relation(now, DATE), 'op_currency_condition', true)));
  expect(ifs(kept)).toEqual([]);
  expect(relations(kept).filter(r => r.conditional)).toEqual([]);
  expect(mapping(kept).mapping.operations.slice(-2).map(o => o.id)).toEqual(['op_currency', 'op_order_date']);
  const gone = after(now, edited(removeCondition(now, relation(now, DATE), 'op_currency_condition', false)));
  expect(relations(gone).some(r => r.target.endsWith(CURRENCY) || r.target.endsWith(DATE))).toBe(false);
});

test('a rule that is there gets a condition, and loses it again', () => {
  const r = relation(ORDER, CURRENCY), at = got<ConditionAt>(conditionAt(ORDER, r)), before = mapping(ORDER).mapping.operations, i = before.findIndex(o => o.id === r.operations.at(-1));
  expect(why(writeCondition(ORDER, at, at.draft))).toMatch(/Choose the field that is tested/);
  const p = after(ORDER, edited(writeCondition(ORDER, at, { description: ' Old ', cases: [{ was: 0, test: euro }] })));
  expect(mapping(p).mapping.operations[i]).toEqual({ id: 'op_currency_condition', description: 'Old', if: isEuro, then: [before[i]] });
  expect(mapping(after(p, edited(removeCondition(p, relation(p, CURRENCY), 'op_currency_condition', true)))).mapping.operations).toEqual(before);
});

test('a test changes into another sort, with its description', () => {
  const at = got<ConditionAt>(conditionAt(FIRST, relation(FIRST, CURRENCY), 'op_currency_condition'));
  const p = after(FIRST, edited(writeCondition(FIRST, at, { description: 'Why', cases: [{ was: 0, test: { ...emptyTest('and'), all: [euro, { ...emptyTest('exists'), left: euro.left }] } }] })));
  expect(ifs(p)[0]).toMatchObject({ id: 'op_currency_condition', description: 'Why', if: { and: [isEuro, { exists: euro.left }] }, then: [{ id: 'op_currency' }] });
  const again = got<ConditionAt>(conditionAt(p, relation(p, CURRENCY), 'op_currency_condition'));
  expect(textOf(after(p, edited(writeCondition(p, again, { description: '', cases: [{ was: 0, test: euro }] })))).length).toBe(textOf(FIRST).length);
  expect(why(writeCondition(FIRST, at, { description: '', cases: [{ was: 0, test: { ...emptyTest('or'), all: [euro] } }] }))).toMatch(/at least two/);
  expect(why(writeCondition(FIRST, at, { description: '', cases: [{ was: 0, test: { ...euro, left: { from: 'nobody' } } }] }))).toMatch(/"nobody" is not defined/);
});

test('removing the rule of one branch keeps what the others mean', () => {
  const lit = (id: string, target: string): Operation => ({ id, transform: { literal: 'x', target: [target] } });
  const make = (op: Partial<Operation>) => { const { path, doc } = mapping(FREE), copy = structuredClone(doc) as typeof doc; copy.mappings.find(m => m.id === FREE.mapping)!.operations.push({ id: 'op_if', if: isEuro, ...op } as Operation); return after(FREE, { path, text: JSON.stringify(copy, null, 2), label: '', mapping: '' }); };
  const without = (p: Place, id: string) => { const r = relations(p).find(x => x.operations.at(-1) === id)!, gone = remove(p, r, ''); return ifs(after(p, (gone as { edit: Edit }).edit))[0]; };
  const p = make({ then: [lit('a', CURRENCY)], elseIf: [{ if: isEuro, then: [lit('b', CURRENCY)] }], else: [lit('c', CURRENCY)] });
  // The last branch must not begin to apply to the case of the first or the second.
  expect(without(p, 'a')).toMatchObject({ then: [], elseIf: [{}], else: [{}] });
  expect(without(p, 'b')).toMatchObject({ elseIf: [{ then: [] }], else: [{}] });
  expect(without(p, 'c')).not.toHaveProperty('else');
  expect(without(make({ then: [lit('a', CURRENCY)], elseIf: [{ if: isEuro, then: [lit('b', CURRENCY)] }] }), 'b')).not.toHaveProperty('elseIf');
});

test('a form that was opened before the condition changed never writes into another case', () => {
  const BODY = 'map_invoice_body', eq = (v: string) => ({ equals: [{ from: 'order', path: ['el_order_currency'] }, { literal: v }] }), copy = (id: string, literal: string) => ({ id, map: { source: { literal }, target: ['el_inv_currency'] } });
  const unit = project.units.find(u => mappingsOf(u).some(m => m.path.includes('order-to-invoice') && m.mapping.id === BODY))!, { path, doc } = mappingsOf(unit).find(m => m.mapping.id === BODY)!;
  /** The example with a condition for the currency, and nothing for the date. */
  const having = (...values: string[]): Place => {
    const d = structuredClone(doc) as typeof doc, m = d.mappings.find(x => x.id === BODY)!, [one, ...more] = values;
    m.operations = [...m.operations.filter(o => !/el_inv_currency|el_inv_order_date/.test(JSON.stringify(o))), { id: 'op_if', if: eq(one), then: [copy('op_0', one)], ...more.length && { elseIf: more.map((v, i) => ({ if: eq(v), then: [copy(`op_${i + 1}`, v)] })) } }];
    const p = withText(project, path, JSON.stringify(d, null, 2));
    return { project: p, unit: p.units.find(u => u.folder === unit.folder)!, mapping: BODY };
  };
  const before = having('EUR', 'USD'), at = ruleAt(before, 'output/el_inv_order_date');
  if ('refused' in at) throw new Error(at.refused);
  const draft = (when: string) => ({ ...emptyDraft('copy'), source: { from: 'order', path: ['el_order_date'] }, when }), usd = at.cases.find(c => c.label.endsWith('otherwise if order.currency = "USD"'))!.key;
  expect(writeRule(before, at, draft(usd))).toHaveProperty('edit');
  // The branch is gone, has another test or place, or the first test is another one.
  for (const now of [having('EUR'), having('EUR', 'GBP'), having('EUR', 'GBP', 'USD'), having('GBP', 'USD')]) expect(writeRule(now, at, draft(usd))).toEqual({ refused: 'This case is not there any more. Choose again when the rule applies' });
  const r = mappingRelations(mappingsOf(before.unit).find(m => m.mapping.id === BODY)!.mapping, []).find(x => x.operations.includes('op_0'))!, c = conditionAt(before, r, 'op_if');
  if ('refused' in c) throw new Error(c.refused);
  for (const now of [having('EUR'), having('EUR', 'GBP'), having('EUR', 'USD', 'GBP')]) expect(writeCondition(now, c, c.draft)).toEqual({ refused: 'This condition was changed after the form was opened. Cancel, and open it again' });
  expect(writeCondition(before, c, c.draft)).toHaveProperty('edit');
});

test('a rule moves to another case, and stays the same rule', () => {
  const three = add(add(FIRST, { literal: 'USD', when: caseOf(FIRST, `${IF}: otherwise`) }), { literal: 'GBP', when: `next:op_currency_condition::${IF}`, test: { ...euro, right: { literal: 'P' } } });
  const p = after(three, (remove(three, relation(three, DATE), '') as { edit: Edit }).edit), dated = add(p, { kind: 'copy', source: { from: 'order', path: ['el_order_date'] }, description: 'Agreed', when: caseOf(p, IF, DATE) }, DATE);
  const move = (from: Place, when: string, target = DATE, id?: string, more: Partial<Draft> = {}) => { const r = relations(from).find(x => x.target === `output/${target}` && (!id || x.operations.at(-1) === id))!, at = got<RuleAt>(ruleAt(from, r.target, r)); return writeRule(from, at, { ...at.draft, when: when && at.cases.find(c => c.label === when)!.key, ...more }); };
  const at = got<RuleAt>(ruleAt(dated, `output/${DATE}`, relation(dated, DATE)));
  expect(at.partly).toBe(false);
  expect(at.cases.map(c => [c.label, c.now, c.taken])).toEqual([[IF, true, undefined], [`${IF}: otherwise if order.currency = "P"`, undefined, undefined], [`${IF}: otherwise`, undefined, undefined], [`${IF}: otherwise when…`, undefined, undefined]]);
  expect(at.cases.find(c => c.now)!.key).toBe(at.draft.when);
  const other = after(dated, edited(move(dated, `${IF}: otherwise`)));
  expect(ifs(other)[0].then!.map(o => o.id)).toEqual(['op_currency']);
  expect(ifs(other)[0].else!.at(-1)).toEqual({ id: 'op_order_date', description: 'Agreed', map: { source: { from: 'order', path: ['el_order_date'] }, target: [DATE] } });
  // The rule can change on the way, and be used always.
  const always = after(other, edited(move(other, '', DATE, undefined, { description: '' })));
  expect(mapping(always).mapping.operations.at(-1)).toEqual({ id: 'op_order_date', map: { source: { from: 'order', path: ['el_order_date'] }, target: [DATE] } });
  expect(ifs(always)).toEqual(ifs(p));
  // A case that is filled is shown, and cannot be chosen.
  const [first] = relations(three).filter(r => r.target === `output/${CURRENCY}`), taken = got<RuleAt>(ruleAt(three, first.target, first));
  expect(taken.partly).toBe(true);
  expect(taken.cases.filter(c => c.taken)).toHaveLength(2);
  expect(why(move(three, taken.cases.find(c => c.taken)!.label, CURRENCY))).toMatch(/not there any more/);
  expect(why(move(three, '', CURRENCY))).toMatch(/Choose when/);
  for (const x of [dated, other, always]) expect(errors(x)).toEqual([]);
});

test('what a rule leaves empty goes, unless other cases need it', () => {
  const two = add(FIRST, { literal: 'USD', when: `next:op_currency_condition::${IF}`, test: { ...euro, right: { literal: 'P' } } }), other = relations(two).filter(r => r.target === `output/${CURRENCY}`);
  const move = (r: Relation, label: string) => { const at = got<RuleAt>(ruleAt(two, r.target, r)); return ifs(after(two, edited(writeRule(two, at, { ...at.draft, when: at.cases.find(c => c.label === label)!.key }))))[0]; };
  expect(move(other[1], `${IF}: otherwise`)).toMatchObject({ then: [{ id: 'op_currency' }], else: [{ id: 'op_currency_2' }] });
  expect(move(other[0], `${IF}: otherwise`)).toMatchObject({ then: [], elseIf: [{ then: [{ id: 'op_currency_2' }] }], else: [{ id: 'op_currency' }] });
  // The only rule of a condition.
  const r = relation(FIRST, CURRENCY), at = got<RuleAt>(ruleAt(FIRST, r.target, r)), p = after(FIRST, edited(writeRule(FIRST, at, { ...at.draft, when: '' })));
  expect(ifs(p)).toEqual([]);
  expect(mapping(p).mapping.operations.at(-1)).toMatchObject({ id: 'op_currency' });
});

test('every rule of the examples can move wherever its form offers it, and back', () => {
  let n = 0;
  for (const unit of project.units) for (const { mapping: { id } } of mappingsOf(unit)) {
    const p: Place = { project, unit, mapping: id };
    for (const r of relations(p).filter(x => x.conditional)) {
      const at = ruleAt(p, r.target, r);
      if ('refused' in at) continue;
      for (const c of [...at.partly ? [] : [undefined], ...at.cases.filter(x => !x.taken && !x.now && !x.test)]) {
        const w = writeRule(p, at, { ...at.draft, when: c?.key ?? '' });
        // The checker can refuse a place; the file must not become wrong.
        if ('refused' in w) continue;
        const q = after(p, w.edit), op = at.operation!, count = (x: unknown): number => JSON.stringify(x).split(`"id":"${op}"`).length - 1;
        expect(count(mapping(q).mapping.operations), `${id} ${op}`).toBe(1);
        expect(JSON.stringify(mapping(q).mapping)).not.toContain('moved');
        n++;
      }
    }
  }
  expect(n).toBeGreaterThan(3);
});

test('the cases of a condition change places with their rules, and one is removed', () => {
  const p = add(add(FIRST, { literal: 'USD', when: caseOf(FIRST, `${IF}: otherwise`) }), { literal: 'GBP', when: `next:op_currency_condition::${IF}`, test: { ...euro, right: { literal: 'P' } } });
  const first = relations(p).find(r => r.operations.at(-1) === 'op_currency')!, at = got<ConditionAt>(conditionAt(p, first, 'op_currency_condition')), [a, b] = at.draft.cases;
  expect(at).toMatchObject({ fills: [['currency'], ['currency']], otherwise: ['currency'] });
  const turned = writeCondition(p, at, { ...at.draft, cases: [b, a] });
  expect('question' in turned && turned.question).toBeFalsy();
  const now = ifs(after(p, edited(turned)))[0], was = ifs(p)[0];
  expect(now).toEqual({ ...was, if: was.elseIf![0].if, then: was.elseIf![0].then, elseIf: [{ if: was.if, then: was.then }] });
  // Removing the first one makes the second one the first.
  const less = writeCondition(p, at, { ...at.draft, cases: [b] });
  expect(less.question).toMatchObject({ items: ['currency: filled in fewer cases'] });
  expect(ifs(after(p, edited(less)))[0]).toEqual({ id: was.id, if: was.elseIf![0].if, then: was.elseIf![0].then, else: was.else });
  expect(ifs(after(p, edited(writeCondition(p, at, { ...at.draft, cases: [a] }))))[0]).toEqual({ id: was.id, if: was.if, then: was.then, else: was.else });
  expect(why(writeCondition(p, at, { ...at.draft, cases: [] }))).toMatch(/at least one test/);
  // Without any rule left, the condition goes too.
  const two = add(FIRST, { literal: 'USD', when: `next:op_currency_condition::${IF}`, test: { ...euro, right: { literal: 'P' } } }), empty = after(two, (remove(two, relations(two).find(r => r.operations.at(-1) === 'op_currency')!, '') as { edit: Edit }).edit);
  const last = got<ConditionAt>(conditionAt(empty, relation(empty, CURRENCY), 'op_currency_condition')), w = writeCondition(empty, last, { ...last.draft, cases: [last.draft.cases[0]] });
  expect(w.question!.items).toEqual(['currency: no longer filled by this condition']);
  expect(ifs(after(empty, edited(w)))).toEqual([]);
});

test('a case with something unknown keeps its place', () => {
  const { path, doc } = mapping(FIRST), copy = structuredClone(doc) as typeof doc, op = copy.mappings.find(m => m.id === FIRST.mapping)!.operations.at(-1)!;
  op.elseIf = [{ if: { exists: euro.left }, then: [], note: 'x' } as never];
  const p = after(FIRST, { path, text: JSON.stringify(copy, null, 2), label: '', mapping: '' }), at = got<ConditionAt>(conditionAt(p, relation(p, CURRENCY), 'op_currency_condition'));
  expect(why(writeCondition(p, at, { ...at.draft, cases: [...at.draft.cases].reverse() }))).toMatch(/does not know/);
  expect(writeCondition(p, at, at.draft)).toHaveProperty('edit');
});
