import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The report of an export says what the original has and UDM does not, so that it is not missing without a word.

const T = { type: 'string' }, SCHEMA = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Order', type: 'object', additionalProperties: false, properties: { price: { type: 'number', multipleOf: 0.25 }, tip: { type: 'number', multipleOf: 0.25 }, code: { ...T, 'x-mask': 'SECRET' }, to: { $ref: '#/$defs/Place' } }, $defs: { Place: { type: 'object', minProperties: 1, properties: { city: T } } } }, null, 2);
const form = (page: Page) => page.locator('.document:not(.away)'), part = (page: Page) => form(page).getByRole('region', { name: 'Not in this file' }), head = (page: Page) => part(page).locator('summary').first();
const dir = (page: Page, work: 'without original' | 'without links') => page.evaluate(async work => {
  const at = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shop')).getDirectoryHandle('schemas');
  if (work === 'without original') { await at.removeEntry('originals', { recursive: true }); return; }
  const file = await at.getFileHandle('order.udm.json'), doc = JSON.parse(await (await file.getFile()).text());
  delete doc.source.links;
  const out = await file.createWritable(); await out.write(JSON.stringify(doc, null, 2)); await out.close();
}, work);
async function open(page: Page) { await page.goto('/'); await page.getByRole('button', { name: 'Open folder' }).click(); }
async function imported(page: Page, name = 'order.json', text = SCHEMA) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }) }));
  await open(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose files', exact: true }).click();
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
  await expect(form(page).getByRole('button', { name: 'Import', exact: true })).toBeVisible();
  const seen = form(page).getByRole('checkbox', { name: /^I have seen/ });
  if (await seen.count()) await seen.check();
  await form(page).getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Save 3 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
}
async function another(page: Page, format?: string) {
  await page.getByRole('button', { name: 'Export this schema' }).click();
  const way = form(page).getByRole('radio', { name: 'Another format' });
  if (!await way.isChecked()) await way.check();
  if (format) await form(page).getByLabel('Format', { exact: true }).selectOption(format);
}
const accessible = async (page: Page) => { for (const colorScheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme }); expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]); } };

test('the report says what is missing, leads to the field and the line, and nothing has to be confirmed for it', async ({ page }) => {
  await imported(page);
  await another(page, 'openapi');
  await expect(head(page)).toContainText('Not in this file, because UDM does not have it: 6');
  await expect(head(page)).toContainText('4 rules, 1 that may be a rule, 1 remark');
  await expect(part(page)).toContainText('Smallest number of fields: 1');
  await expect(part(page)).not.toContainText('SECRET');
  await expect(part(page).getByRole('checkbox')).toHaveCount(0);
  await expect(form(page).getByRole('button', { name: 'Save a copy' })).toBeEnabled();
  await accessible(page);
  await page.emulateMedia({ colorScheme: 'light' });
  // With the keyboard.
  const twice = part(page).locator('summary').filter({ hasText: 'Multiple of: 0.25' });
  await expect(twice).toContainText('2 places');
  await twice.press('Enter');
  await part(page).getByRole('button', { name: 'Order / tip' }).press('Enter');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('tip');
  await page.getByRole('tab', { name: /^Export/ }).click();
  await part(page).getByRole('button', { name: /^Show Smallest number of fields in order\.json, line \d+$/ }).press('Enter');
  await expect(page.getByRole('region', { name: /^Content of .*order\.json$/ }).locator('mark')).toContainText('"minProperties": 1');
});

test('it follows the format and the definition to start with', async ({ page }) => {
  await imported(page);
  await another(page, 'openapi');
  await expect(part(page)).toContainText('No other fields');
  await form(page).getByLabel('Start with').selectOption('Place');
  await expect(head(page)).toContainText('not have it: 1');
  await expect(part(page)).toContainText('5 more are only about something that is not in this file.');
  await form(page).getByLabel('Start with').selectOption('');
  await form(page).getByLabel('Format', { exact: true }).selectOption('xsd');
  // An XSD never allows others, and the report says so above.
  await expect(head(page)).toContainText('not have it: 5');
  await expect(part(page)).not.toContainText('No other fields');
  // The original itself has everything, so there is no such group.
  await form(page).getByRole('radio', { name: /^Updated original/ }).check();
  await expect(part(page)).toHaveCount(0);
});

for (const [what, text] of [['without original', /not known\. The original schemas\/originals\/.*order\.json is not there, or cannot be read/], ['without links', /not known\. The schema is not connected with its original/]] as const) test(`${what}: it says that this is not known, and the file can still be saved`, async ({ page }) => {
  await imported(page);
  await dir(page, what);
  await open(page);
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: /^order/i }).first().click();
  await another(page);
  await expect(part(page)).toContainText(text);
  await expect(part(page)).toContainText('The original can have rules that are not in this file.');
  await expect(part(page)).not.toContainText('Nothing was found');
  await expect(form(page).getByRole('button', { name: 'Save a copy' })).toBeEnabled();
  await accessible(page);
  await part(page).getByRole('button', { name: 'Connect with the original' }).press('Enter');
  await expect(page.getByRole('tab', { name: /^Connect/ })).toBeVisible();
});

test('a schema that was made by hand has no such group', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('treeitem', { name: /system-customers\.udm\.json/ }).click();
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(form(page).getByRole('region', { name: 'Report' })).toBeVisible();
  await expect(part(page)).toHaveCount(0);
});

for (const [name, text, rule] of [
  ['order.xsd', '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="Order"><xs:complexType><xs:sequence><xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string"/><xs:any minOccurs="0"/></xs:sequence></xs:complexType></xs:element></xs:schema>', 'Other elements'],
  ['order.yaml', 'openapi: 3.1.0\ninfo: { title: S, version: "1" }\npaths: {}\ncomponents:\n  schemas:\n    Order:\n      type: object\n      minProperties: 1\n      properties: { a: { type: string } }\n', 'Smallest number of fields: 1'],
] as const) test(`from ${name}`, async ({ page }) => {
  await imported(page, name, text);
  await another(page);
  for (const [format, line] of [['json-schema', '"$schema"'], ['openapi', '"openapi"'], ['xsd', '<xs:schema']]) {
    await form(page).getByLabel('Format', { exact: true }).selectOption(format);
    await expect(form(page).getByRole('region', { name: 'Exported schema' })).toContainText(line);
    await expect(part(page)).toContainText(rule);
  }
});
