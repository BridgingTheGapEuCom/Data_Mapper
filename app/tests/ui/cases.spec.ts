import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { BmdlDocument, Element, ObjectType, UdmDocument } from '../../src/domain/formats';
import { exampleFiles } from '../domain/examples';
import { button, footer, front, openFolder, panel, readFiles } from './author';

// Fields that depend on the value of another one, and "at least one of": from an import through the Schema Editor into the
// original, written with the keyboard, and what the Mapping Editor shows and the checker says.
const problems: string[] = [];
test.use({ viewport: { width: 1500, height: 1000 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); }); });
test.afterEach(() => expect(problems).toEqual([]));
const axe = async (page: Page) => { for (const scheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme: scheme }); expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]); } };
const field = (page: Page, name: string) => front(page).getByRole('treeitem', { name: new RegExp(`^${name},`) }), mark = (page: Page, name: string) => field(page, name).locator('.rule');
const save = async (page: Page) => { await page.keyboard.press('Control+s'); await expect(footer(page)).toContainText('Saved'); return readFiles(page); };
const select = (page: Page, label: string) => panel(page).getByLabel(label, { exact: true });

const PAYMENT = `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Payment",
  "oneOf": [
    { "type": "object", "properties": { "kind": { "const": "card" }, "number": { "type": "string" } }, "required": ["kind", "number"], "x-team": "cards" },
    { "type": "object", "properties": { "kind": { "const": "iban" }, "iban": { "type": "string" }, "bic": { "type": "string" } }, "required": ["kind", "iban"] }
  ]
}
`;
test('a payment is imported, its cases are shown and changed, and the original gets exactly this', async ({ page }) => {
  await openFolder(page, []);
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await button(page, 'Import').click();
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Choose files').click();
  await (await chooser).setFiles({ name: 'payment.json', mimeType: 'application/json', buffer: Buffer.from(PAYMENT) });
  // Nothing is lost, so nothing has to be confirmed.
  await expect(front(page)).not.toContainText('does not forbid');
  await expect(front(page).getByRole('checkbox', { name: /^I have seen/ })).toHaveCount(0);
  await front(page).getByRole('button', { name: 'Import', exact: true }).click();
  await button(page, /^Expand all of/).first().click();
  await expect(field(page, 'number')).toHaveAccessibleName(/described if kind is card, and then required; for other values, it can be there but is not described/);
  for (const [name, text] of [['kind', 'decides'], ['number', 'for card *'], ['iban', 'for iban *'], ['bic', 'for iban']]) await expect(mark(page, name)).toHaveAttribute('data-mark', text);
  await field(page, 'bic').click();
  await expect(select(page, 'Depends on')).toHaveValue(/kind/);
  await expect(select(page, 'If kind is card')).toHaveValue('no');
  await expect(select(page, 'If kind is iban')).toHaveValue('optional');
  // The source does not forbid it for a card, and this can be seen.
  await expect(select(page, 'Outside of its cases').locator('option:checked')).toHaveText('Can be there');
  await axe(page);
  // With the keyboard: "Required" is chosen by its first letter.
  await select(page, 'If kind is iban').focus();
  await page.keyboard.press('r');
  await expect(select(page, 'If kind is iban')).toHaveValue('required');
  await expect(mark(page, 'bic')).toHaveAttribute('data-mark', 'for iban *');
  await field(page, 'kind').click();
  await expect(panel(page).getByRole('region', { name: 'Other fields depend on it' })).toContainText(/If kind is iban\s*iban is required, bic is required/);
  await button(page, 'About this schema').click();
  await button(page, 'Export this schema').click();
  await expect(front(page).getByRole('region', { name: 'Report' })).toContainText('1 change since the import · 1 updated');
  const download = page.waitForEvent('download');
  await button(page, 'Save a copy').click();
  expect(fs.readFileSync(await (await download).path(), 'utf8')).toBe(PAYMENT.replace('"required": ["kind", "iban"]', '"required": ["kind", "iban", "bic"]'));
});

const el = (id: string, type: object = { builtin: 'string' }, required = false) => ({ id: `el_${id}`, name: id, role: 'property', required, nullable: false, type });
const OWN = JSON.stringify({ udmVersion: '0.1', id: 'udm_contact', version: '1', name: 'Contact', definitions: [{ id: 'def_contact', name: 'Contact', type: { object: { elements: [el('way', undefined, true), el('level', { builtin: 'integer' }), el('mail'), el('phone'), el('prefix')] } } }] }, null, 2) + '\n';
async function contact(page: Page) {
  await openFolder(page, [{ path: 'work/contact.udm.json', text: OWN }]);
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: 'Contact' }).click();
  await button(page, /^Expand all of/).first().click();
}
const objectOf = (text: string) => ((JSON.parse(text) as UdmDocument).definitions[0].type as { object: ObjectType }).object;
test('a rule is made by hand: a value that the schema does not list, a number, and all of it taken back', async ({ page }) => {
  await contact(page);
  await field(page, 'mail').click();
  await expect(select(page, 'Depends on')).toHaveValue('');
  await select(page, 'Depends on').selectOption('way');
  // Nothing is in the file yet, because nothing depends on it yet.
  await expect(footer(page)).not.toContainText('Not saved');
  await select(page, 'Add a value').fill('mail');
  await page.keyboard.press('Enter');
  await select(page, 'Add a value').fill('mail');
  await page.keyboard.press('Enter');
  await expect(panel(page)).toContainText('This value is already here');
  await select(page, 'If way is mail').selectOption('Required');
  await expect(select(page, 'If it is anything else')).toHaveValue('optional');
  await expect(mark(page, 'mail')).toHaveAttribute('data-mark', '* if mail');
  await select(page, 'If it is anything else').selectOption('Not in this case');
  await expect(mark(page, 'mail')).toHaveAttribute('data-mark', 'for mail *');
  // Only this forbids it. With the keyboard: "Must not be there" is chosen by its first letter.
  await select(page, 'Outside of its cases').focus();
  await page.keyboard.press('m');
  await expect(mark(page, 'mail')).toHaveAttribute('data-mark', 'only mail *');
  await expect(field(page, 'mail')).toHaveAccessibleName(/only there if way is mail, and then required/);
  await axe(page);
  await field(page, 'phone').click();
  await select(page, 'Depends on').selectOption('level');
  await select(page, 'Add a value').fill('two');
  await page.keyboard.press('Enter');
  await expect(panel(page)).toContainText('This has to be a number');
  await select(page, 'Add a value').fill('2');
  await page.keyboard.press('Enter');
  await select(page, 'If level is 2').selectOption('Required');
  const saved = (await save(page))['work/contact.udm.json'];
  expect(JSON.parse(saved)).toMatchObject({ udmVersion: '0.2' });
  expect(objectOf(saved).composition).toEqual([{ kind: 'when', by: 'el_way', only: ['el_mail'], cases: [{ values: ['mail'], elements: ['el_mail'], required: ['el_mail'] }] }, { kind: 'when', by: 'el_level', cases: [{ values: [2], required: ['el_phone'] }] }]);
  await expect(footer(page)).toContainText(/0 errors\s*0 warnings/);
  await select(page, 'Depends on').selectOption('Nothing');
  await field(page, 'mail').click();
  await select(page, 'Depends on').selectOption('Nothing');
  expect((await save(page))['work/contact.udm.json']).toBe(OWN);
});
test('at least one of several fields', async ({ page }) => {
  await contact(page);
  await front(page).getByRole('treeitem', { name: /^Contact/ }).click();
  await select(page, 'At least one of its fields').selectOption('Has to be there');
  const part = panel(page).getByRole('region', { name: 'Options' }), of = (name: string) => part.getByLabel(name, { exact: true });
  await of('mail').selectOption('An option of its own');
  await of('phone').selectOption('An option of its own');
  await of('prefix').selectOption('Option 2: phone');
  await expect(of('prefix').locator('option:checked')).toHaveText('Option 2: phone with prefix');
  await axe(page);
  await expect(field(page, 'phone')).toHaveAccessibleName(/at least one of these is there: mail, phone with prefix/);
  expect(objectOf((await save(page))['work/contact.udm.json']).composition).toEqual([{ kind: 'anyOf', required: true, options: [['el_mail'], ['el_phone', 'el_prefix']] }]);
  await of('mail').selectOption('Not part of it');
  await expect(part).toContainText('At least one of several needs two or more');
  await select(page, 'At least one of its fields').selectOption('No such rule');
  await expect(part).toHaveCount(0);
  expect((await save(page))['work/contact.udm.json']).toBe(OWN);
});

const FOLDER = exampleFiles().filter(f => f.path.startsWith('bmdl-draft/order-to-invoice/')).map(f => ({ path: `work/${f.path.split('/').at(-1)!}`, text: f.text! }));
/** The invoice needs a state, if it is in dollars, and a tax number only in euros. */
const FILES = FOLDER.map(f => {
  if (!f.path.endsWith('billing-invoice.udm.json')) return f;
  const doc = JSON.parse(f.text) as UdmDocument, o = (doc.definitions.find(d => d.id === 'def_invoice')!.type as { object: ObjectType }).object;
  doc.udmVersion = '0.2'; o.elements.push(el('state') as Element, el('tax') as Element);
  o.composition = [{ kind: 'when', by: 'el_inv_currency', only: ['el_tax'], cases: [{ values: ['USD'], required: ['el_state'] }, { values: ['EUR'], elements: ['el_tax'], required: ['el_tax'] }] }];
  return { ...f, text: JSON.stringify(doc, null, 2) };
});
test('in a mapping: which fields belong to which value, what may be missing, and what certainly is', async ({ page }) => {
  await openFolder(page, FILES);
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.getByRole('treeitem', { name: /^Create Invoice: body/ }).click();
  await list.click();
  const row = (name: string) => front(page).locator('[data-column="output"]').getByRole('treeitem', { name: new RegExp(`^${name},`) });
  for (const [name, text] of [['currency', 'decides'], ['state', '* if USD'], ['tax', 'only EUR *']]) await expect(row(name).locator('.rule')).toHaveAttribute('data-mark', text);
  await expect(row('tax')).toHaveAccessibleName(/only there if currency is EUR, and then required/);
  await expect(footer(page)).toContainText(/0 errors\s*2 warnings/);
  // Nobody knows if they are needed, so they do not count as missing.
  await expect(footer(page)).toContainText('13 mapped');
  await expect(footer(page)).not.toContainText('required and not mapped');
  await axe(page);
  await footer(page).getByRole('button').filter({ hasText: /warning/ }).first().click();
  await expect(page.locator('body')).toContainText('if currency is "USD", this field is required, but not mapped. It is not known if it can have this value');
  await axe(page);
  const doc = JSON.parse(FILES.find(f => f.path.endsWith('.bmdl.json'))!.text) as BmdlDocument;
  expect(JSON.parse((await readFiles(page))['work/mapping.bmdl.json'])).toEqual(doc);
});
test('in a mapping that gives the deciding field a value, only the fields of this case are needed', async ({ page }) => {
  const always = (v: string) => FILES.map(f => {
    if (!f.path.endsWith('.bmdl.json')) return f;
    const doc = JSON.parse(f.text) as BmdlDocument;
    for (const m of doc.mappings) m.operations = m.operations.map(o => JSON.stringify(o).includes('"target":["el_inv_currency"]') ? { id: o.id, transform: { literal: v, target: ['el_inv_currency'] } } as typeof o : o);
    return { ...f, text: JSON.stringify(doc, null, 2) };
  });
  await openFolder(page, always('USD'));
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.getByRole('treeitem', { name: /^Create Invoice: body/ }).click();
  await list.click();
  await expect(footer(page)).toContainText(/0 errors\s*1 warning/);
  await expect(footer(page)).toContainText('1 required and not mapped');
  await footer(page).getByRole('button').filter({ hasText: /warning/ }).first().click();
  await expect(page.locator('body')).toContainText('currency is always "USD", so this field is required, but not mapped');
  await expect(page.locator('body')).not.toContainText('It is not known');
});
