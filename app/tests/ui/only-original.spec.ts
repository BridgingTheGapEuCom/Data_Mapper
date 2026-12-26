import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// What only the original says, beside the field or definition that it is about. It is only for reading.

const SCHEMA = `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Order",
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "price": { "$ref": "#/$defs/Money", "description": "What it costs", "maximum": 900 },
    "tip": { "$ref": "#/$defs/Money" },
    "code": { "type": "string", "x-mask": "SECRET", "not": { "const": "SECRET" } },
    "plain": { "type": "string" },
    "customer": { "$ref": "#/$defs/Customer" },
    "payer": { "$ref": "#/$defs/Customer" }
  },
  "$defs": {
    "Money": { "type": "number", "multipleOf": 0.25 },
    "Customer": {
      "type": "object",
      "minProperties": 1,
      "properties": { "name": { "type": "string", "$comment": "SECRET" } }
    }
  }
}
`;
type Files = Record<string, string>;
const put = (page: Page, files: Files) => page.evaluate(async files => {
  for (const [at, text] of Object.entries(files)) {
    const steps = at.split('/'), name = steps.pop()!;
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true });
    for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: true });
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await out.write(text); await out.close();
  }
}, files);
const read = (page: Page): Promise<Files> => page.evaluate(async () => {
  const out: Files = {}, walk = async (dir: FileSystemDirectoryHandle, at: string): Promise<void> => { for await (const [n, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`); else out[`${at}${n}`] = await (await (h as FileSystemFileHandle).getFile()).text(); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }), '');
  return out;
});
const form = (page: Page) => page.locator('.document:not(.away)'), only = (page: Page) => form(page).getByRole('region', { name: 'Only in the original' }), head = (page: Page) => only(page).locator('summary');
const row = (page: Page, name: string) => form(page).getByRole('treeitem', { name: new RegExp(`^${name}\\b`) }).first();
async function start(page: Page) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }) }));
  await page.goto('/');
}
async function open(page: Page, name: RegExp) {
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name }).click();
}
async function imported(page: Page) {
  await start(page);
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose files', exact: true }).click();
  await (await chooser).setFiles({ name: 'order.json', mimeType: 'application/json', buffer: Buffer.from(SCHEMA) });
  await form(page).getByRole('checkbox', { name: /^I have seen/ }).check();
  await form(page).getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Save 3 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
}
const axe = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

test('a field shows what only the original says, with its meaning, and it leads to the line', async ({ page }) => {
  await imported(page);
  await row(page, 'price').click();
  await expect(head(page)).toHaveText('Only in the original (JSON Schema): 1 rule');
  await expect(only(page).getByRole('listitem')).toBeHidden();
  // Everything works with the keyboard.
  await head(page).press('Enter');
  const it = only(page).getByRole('listitem');
  await expect(it).toContainText('Multiple of: 0.25');
  await expect(it).toContainText('Decides which messages are valid');
  await expect(it).toContainText('Not in UDM. The original keeps it as it is');
  await expect(it).toContainText('The original says this once for several places');
  await expect(it).toContainText('Also for: Money');
  // Nothing in it can be changed.
  await expect(only(page).getByRole('textbox')).toHaveCount(0);
  await expect(only(page).getByRole('combobox')).toHaveCount(0);
  await axe(page);
  await it.getByRole('button', { name: 'Show Multiple of in order.json, line 15' }).press('Enter');
  const text = page.getByRole('region', { name: /^Content of .*order\.json$/ });
  await expect(text).toBeFocused();
  await expect(text.locator('mark')).toContainText('"multipleOf": 0.25');
  await expect(text.locator('mark')).toBeInViewport();
  await expect(text).toHaveText(SCHEMA.trimEnd(), { useInnerText: false });
  await axe(page);
});

test('an unknown word is not explained, no value is shown, and it stays open from field to field', async ({ page }) => {
  await imported(page);
  await row(page, 'code').click();
  await expect(head(page)).toHaveText('Only in the original (JSON Schema): 1 rule, 1 that may be a rule');
  await head(page).click();
  await expect(only(page)).toContainText('it is not known here what it means');
  await expect(only(page)).toContainText('Written as x-mask');
  await expect(only(page)).not.toContainText('SECRET');
  await row(page, 'plain').click();
  await expect(only(page)).toContainText('Nothing more was found in the original (JSON Schema) for this');
  await row(page, 'price').click();
  await expect(only(page).getByRole('listitem')).toBeVisible();
});

test('what belongs to a shared definition is shown there, in both views, and leads to it', async ({ page }) => {
  await imported(page);
  await row(page, 'customer').click();
  await only(page).getByRole('button', { name: 'Show what only the original says about Customer' }).press('Enter');
  await expect(form(page).getByRole('tab', { name: 'Definitions' }).or(form(page).getByRole('button', { name: 'Definitions' })).first()).toBeVisible();
  await expect(only(page)).toContainText('Smallest number of fields: 1');
  await expect(only(page)).toContainText('It holds everywhere Customer is used (2 places)');
  await expect(only(page)).toContainText('It is in a reusable part of the original');
  await axe(page);
  await row(page, 'Customer').press('ArrowRight');
  await row(page, 'name').click();
  await expect(only(page)).toContainText('Comment');
  await expect(only(page)).toContainText('Does not decide which messages are valid');
  await form(page).getByText('Structure', { exact: true }).click();
  await expect(only(page)).toContainText('Comment');
});

test('it is still there after a change, after saving and after opening the project again, and nothing else is written', async ({ page }) => {
  await imported(page);
  const before = await read(page);
  await row(page, 'code').click();
  await head(page).click();
  await page.getByLabel('Name', { exact: true }).fill('secretCode');
  await page.keyboard.press('Enter');
  await expect(row(page, 'secretCode')).toBeVisible();
  await expect(only(page)).toContainText('Not allowed');
  await page.getByRole('button', { name: /^Save/ }).first().click();
  await expect(page.locator('footer')).toContainText('Saved');
  const after = await read(page), changed = Object.keys(after).filter(k => after[k] !== before[k]);
  expect(changed.map(c => c.replace(/^.*\//, '').replace(/^[^.]*/, ''))).toEqual(['.udm.json']);
  // The tab comes back with the project.
  await page.goto('/');
  await page.getByRole('button', { name: 'Open folder' }).click();
  await row(page, 'secretCode').click();
  await expect(head(page)).toHaveText('Only in the original (JSON Schema): 1 rule, 1 that may be a rule');
});

interface Old { name: string; original: string; schema: { source: { main: string; links: string } }; links: object }
const old = (JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../samples/old-imports-4.json'), 'utf8')) as Old[]).find(o => o.name === 'small facts, nothing changed')!;
test('a schema of an older import has it too, says so, and keeps it when the original is read again', async ({ page }) => {
  await start(page);
  await put(page, { 'schemas/it.udm.json': `${JSON.stringify(old.schema, null, 2)}\n`, [`schemas/${old.schema.source.links}`]: `${JSON.stringify(old.links, null, 2)}\n`, [`schemas/${old.schema.source.main}`]: old.original });
  await open(page, /^It\b/);
  const about = form(page).getByRole('button', { name: 'About this schema' });
  if (await about.count()) await about.click();
  await expect(only(page)).toContainText(/The original says more about \d+ fields? (or definition|and definitions)|fields and definitions/);
  await expect(only(page)).toContainText('The original was read in an older way');
  await row(page, 'step').click();
  await expect(head(page)).toHaveText('Only in the original (JSON Schema): 1 rule');
  await row(page, 'id').click();
  await expect(head(page)).toContainText('2 remarks');
  await about.click();
  await page.getByRole('button', { name: 'Read the original again' }).click();
  await form(page).getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('tab', { name: /^It\b/ }).first().click();
  // What UDM can say now is not here any more, and the rest is.
  await row(page, 'id').click();
  await expect(only(page)).toContainText('Nothing more was found');
  await row(page, 'step').click();
  await expect(head(page)).toHaveText('Only in the original (JSON Schema): 1 rule');
  await head(page).click();
  await expect(only(page)).toContainText('Multiple of: 0.05');
  await expect(only(page)).not.toContainText('older way');
});

test('without the original, it says that it is not known, and not that there is nothing', async ({ page }) => {
  await imported(page);
  const files = await read(page), at = Object.keys(files).find(k => k.endsWith('order.json'))!;
  await put(page, { [at]: files[at].replace('0.25', '0.5') });
  await page.getByRole('button', { name: 'Reload' }).click();
  await row(page, 'price').click();
  await expect(only(page)).toContainText('It is not known what else the original says here');
  await expect(only(page)).toContainText('was changed after the import');
  await expect(only(page).getByRole('button', { name: 'Connect with the original' })).toBeVisible();
  await axe(page);
});

test('in the dark, too', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await imported(page);
  await row(page, 'code').click();
  await head(page).click();
  await axe(page);
});
