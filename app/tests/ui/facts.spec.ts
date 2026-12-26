import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { BmdlDocument, Definition, UdmDocument } from '../../src/domain/formats';
import { exampleFiles } from '../domain/examples';
import { button, footer, front, openFolder, panel, readFiles } from './author';

// Formats, digits, exclusive limits, examples and the like: from an import through the Schema Editor into the original,
// and what the Mapping Editor and the checker say when the limits of two fields do not fit.
const problems: string[] = [];
test.use({ viewport: { width: 1500, height: 1000 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); }); });
test.afterEach(() => expect(problems).toEqual([]));
const axe = async (page: Page) => { for (const scheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme: scheme }); expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]); } };

const PAYMENT = `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Payment",
  "description": "A payment",
  "type": "object",
  "properties": {
    "id": { "type": "string", "format": "uuid", "examples": ["p-1"], "readOnly": true, "x-key": 1 },
    "amount": { "type": "number", "exclusiveMinimum": 0, "multipleOf": 0.01, "x-unit": "EUR" },
    "tags": { "type": "array", "items": { "type": "string" }, "uniqueItems": true }
  }
}
`;
const field = (page: Page, name: string) => front(page).getByRole('treeitem', { name: new RegExp(`^${name},`) });
test('small facts are imported, shown, changed and written into the original', async ({ page }) => {
  await openFolder(page, []);
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await button(page, 'Import').click();
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Choose files').click();
  await (await chooser).setFiles({ name: 'payment.json', mimeType: 'application/json', buffer: Buffer.from(PAYMENT) });
  // Nothing of this is lost, so nothing has to be confirmed. The examples are counted.
  await expect(front(page)).toContainText('1 field has examples. They are taken over into the schema.');
  await expect(front(page).getByRole('checkbox', { name: /^I have seen/ })).toHaveCount(0);
  await axe(page);
  await front(page).getByRole('button', { name: 'Import', exact: true }).click();
  await button(page, /^Expand all of/).first().click();
  await expect(field(page, 'id')).toHaveAccessibleName(/only in responses, format uuid, has examples/);
  await expect(field(page, 'id')).not.toHaveAccessibleName(/p-1/);
  await expect(field(page, 'amount')).toHaveAccessibleName(/more than 0, at most 2 digits after the point/);
  await expect(field(page, 'tags')).toHaveAccessibleName(/no entry is there twice/);

  await field(page, 'amount').click();
  const set = async (label: string, value: string) => { await panel(page).getByLabel(label, { exact: true }).fill(value); await panel(page).getByLabel(label, { exact: true }).press('Enter'); };
  await expect(panel(page).getByLabel('More than', { exact: true })).toHaveValue('0');
  await set('Digits after the point', '-1');
  await expect(panel(page)).toContainText('This has to be a whole number, 0 or more');
  await set('Digits after the point', '3');
  await set('Less than', '99.5');
  await panel(page).getByLabel('Deprecated').selectOption('Yes');
  await axe(page);
  await field(page, 'id').click();
  await set('Format', 'ulid');
  await panel(page).getByLabel('Examples').fill('p-2\np-3');
  await page.keyboard.press('Tab');
  await panel(page).getByLabel('Sent in').selectOption('Requests and responses');
  await field(page, 'tags').click();
  await panel(page).getByLabel('An item can be there twice').selectOption('Yes');
  await button(page, 'About this schema').click();
  await button(page, 'Export this schema').click();
  await expect(front(page).getByRole('region', { name: 'Report' })).toContainText('3 changes since the import · 3 updated');
  await expect(front(page).getByRole('region', { name: 'Report' })).toContainText('has other examples');
  await expect(front(page).getByRole('region', { name: 'Report' })).not.toContainText('p-3');
  const download = page.waitForEvent('download');
  await button(page, 'Save a copy').click();
  const out = fs.readFileSync(await (await download).path(), 'utf8');
  expect(out).toBe(PAYMENT.replace('"uuid", "examples": ["p-1"], "readOnly": true,', '"ulid", "examples": ["p-2", "p-3"],').replace('0, "multipleOf": 0.01, "x-unit": "EUR"', '0, "multipleOf": 0.001, "exclusiveMaximum": 99.5, "x-unit": "EUR", "deprecated": true').replace(', "uniqueItems": true', ''));
});

const ORDER = exampleFiles().filter(f => f.path.startsWith('bmdl-draft/order-to-invoice/')).map(f => ({ path: `work/${f.path.split('/').at(-1)!}`, text: f.text! }));
/** The order has a limit for its number, and the invoice has another one. */
const limited = (of: Record<string, Definition['constraints']>) => ORDER.map(f => {
  if (!f.path.endsWith('.udm.json')) return f;
  const doc = JSON.parse(f.text) as UdmDocument;
  for (const d of [...doc.definitions]) if ('object' in d.type) for (const e of d.type.object.elements) if (of[e.id]) { doc.udmVersion = '0.2'; doc.definitions.push({ id: `def_${e.id}`, type: e.type, constraints: of[e.id] }); e.type = { ref: { definition: `def_${e.id}` } }; }
  return { ...f, text: JSON.stringify(doc, null, 2) };
});
const cell = (page: Page, name: string) => front(page).locator('[data-column="output"]').getByRole('treeitem', { name: new RegExp(`^${name},`) }).locator('.cell');
async function mapping(page: Page, files: typeof ORDER) {
  await openFolder(page, files);
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.getByRole('treeitem', { name: /^Create Invoice: body/ }).click();
  await list.click();
}
test('limits that may not fit are a warning, which is shown at the mapping, accepted with a reason, and changes nothing else', async ({ page }) => {
  const files = limited({ el_order_id: [{ kind: 'maxLength', value: 50 }, { kind: 'format', value: 'ulid' }], el_inv_order_reference: [{ kind: 'maxLength', value: 35 }] });
  await mapping(page, files);
  await expect(footer(page)).toContainText(/0 errors\s*1 warning/);
  await expect(front(page).locator('[data-column="output"]').getByRole('treeitem', { name: /^orderReference,/ })).toHaveAccessibleName(/at most 35 characters/);
  await cell(page, 'orderReference').getByRole('button').first().click();
  const card = page.getByRole('dialog');
  await expect(card).toContainText('may not fit');
  await expect(card).toContainText('35');
  await axe(page);
  await button(page, 'Accept…').click();
  await card.getByLabel('Reason for accepting this warning').fill('The shop never uses more than 20');
  await page.keyboard.press('Enter');
  await expect(card.locator('.notes')).toContainText('The shop never uses more than 20');
  await expect(footer(page)).toContainText(/0 errors\s*0 warnings/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  const now = await readFiles(page), before = JSON.parse(ORDER.find(f => f.path.endsWith('.bmdl.json'))!.text) as BmdlDocument, after = JSON.parse(now['work/mapping.bmdl.json']) as BmdlDocument;
  const op = after.mappings.flatMap(m => m.operations).find(o => o.id === 'op_order_reference') as { accepted?: unknown };
  expect(op.accepted).toEqual([{ check: 'limits', reason: 'The shop never uses more than 20' }]);
  delete op.accepted;
  expect(after).toEqual(before);
  for (const f of files.filter(f => f.path.endsWith('.udm.json'))) expect(now[f.path]).toBe(f.text);
});
test('limits that can never fit are an error, and it cannot be accepted', async ({ page }) => {
  await mapping(page, limited({ el_order_id: [{ kind: 'minLength', value: 50 }], el_inv_order_reference: [{ kind: 'maxLength', value: 35 }] }));
  await expect(footer(page)).toContainText(/1 error\s*0 warnings/);
  await cell(page, 'orderReference').getByRole('button').first().click();
  await expect(page.getByRole('dialog')).toContainText('never fit');
  await expect(button(page, 'Accept…')).toHaveCount(0);
});
