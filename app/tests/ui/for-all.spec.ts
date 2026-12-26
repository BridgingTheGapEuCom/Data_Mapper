import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// A change for all uses of a shared part of the original: its whole effect is shown before, and what the schema does
// not show has to be acknowledged.

const T = { type: 'string' }, ref = { $ref: '#/$defs/Price' };
const schema = (more: object = {}) => JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', $defs: {
  Price: { type: 'object', properties: { amount: { type: 'number', maximum: 900 }, note: T } },
  Order: { type: 'object', allOf: [ref], properties: { id: T } }, Refund: { type: 'object', allOf: [ref], properties: { reason: T } },
  Discount: { type: 'object', properties: { off: ref } }, ...more,
} }, null, 2);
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
  const out: Files = {}, walk = async (dir: FileSystemDirectoryHandle, at: string): Promise<void> => { for await (const [n, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`); else out[at + n] = await (await (h as FileSystemFileHandle).getFile()).text(); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }), '');
  return out;
});
const form = (page: Page) => page.locator('.document:not(.away)'), save = (page: Page) => form(page).getByRole('button', { name: 'Save a copy' }), report = (page: Page) => form(page).getByRole('region', { name: 'Report' });
const would = (page: Page) => report(page).getByRole('region', { name: 'What this means: change for all uses' }), apply = (page: Page) => would(page).getByRole('button', { name: 'Apply' }), option = (page: Page) => report(page).getByRole('button', { name: /for everything that uses it…$/ });
const axe = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
async function openFolder(page: Page) {
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
}
/** Imported and saved. Then a mapping and two integrations use it. */
async function start(page: Page, text: string, only?: string) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }) }));
  await page.goto('/');
  await openFolder(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose files', exact: true }).click();
  await (await chooser).setFiles({ name: 'shop.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  if (only) {
    const take = form(page).getByRole('region', { name: 'Take over' });
    await take.getByRole('button', { name: 'None' }).click();
    await take.getByRole('checkbox', { name: only, exact: true }).check();
  }
  const seen = form(page).getByRole('checkbox', { name: /^I have seen/ }), go = form(page).getByRole('button', { name: 'Import', exact: true });
  await expect(form(page).getByText('Reading…')).toHaveCount(0);
  if (await seen.count()) await seen.check();
  await go.click();
  await page.getByRole('button', { name: /^Save \d files$/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const all = await read(page), at = Object.keys(all).find(f => f.endsWith('.udm.json'))!, udm = JSON.parse(all[at]);
  const def = (n: string) => udm.definitions.find((d: { name?: string }) => d.name === n), el = (n: string, f: string) => def(n).type.object.elements.find((e: { name: string }) => e.name === f).id, type = (n: string) => ({ document: udm.id, definition: def(n).id }), last = only ? 'Order' : 'Refund';
  const refs = [{ document: udm.id, version: udm.version, path: `../${at}` }];
  const bmdl = JSON.stringify({ bmdlVersion: '0.1', id: 'bmdl_shop', version: '1', name: 'Shop', mappings: [{ id: 'map_text', name: 'Text to note', schemas: refs, inputs: [{ name: 'in', type: type(last) }], output: type(last), operations: [{ id: 'op_1', map: { source: { from: 'in', path: [el(last, last === 'Order' ? 'id' : 'reason')] }, target: [el(last, 'note')] } }] }] }, null, 2);
  const integration = (n: string, files: object[]) => JSON.stringify({ integrationVersion: '0.1', id: `int_${n}`, version: '1', name: n, systems: [{ id: `sys_${n}`, name: 'Store', interfaces: [{ id: `if_${n}`, name: 'Desk', messages: [{ kind: 'request', parts: [{ id: `part_${n}`, kind: 'body', schema: type(last) }] }] }] }], schemas: refs, mappingFiles: files, flow: { calls: [] } }, null, 2);
  await put(page, { 'm/shop.bmdl.json': bmdl, 'one/integration.json': integration('Returns', [{ document: 'bmdl_shop', version: '1', path: '../m/shop.bmdl.json' }]), 'two/integration.json': integration('Archive', []) });
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.getByRole('tab', { name: /^shop\b/ }).first().click();
}
const row = (page: Page, name: RegExp) => form(page).getByRole('treeitem', { name });
async function noteTo(page: Page, type: string) {
  await row(page, /^Order\b/).first().press('ArrowRight');
  await row(page, /^note\b/).first().click();
  await page.getByLabel('Type', { exact: true }).selectOption({ label: type });
  await page.getByRole('button', { name: 'About this schema' }).click();
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(option(page)).toHaveCount(1);
}
const bytes = async (page: Page) => { const d = page.waitForEvent('download'); await save(page).click(); return fs.readFileSync(await (await d).path(), 'utf8'); };

test('the parts, mappings and integrations are shown, a new problem is confirmed, and it is one step', async ({ page }) => {
  const text = schema();
  await start(page, text);
  const before = await read(page), udmFile = Object.keys(before).find(f => f.endsWith('.udm.json'))!, ids = (t: string) => [...t.matchAll(/"id": "([^"]*)"/g)].map(m => m[1]).sort();
  await noteTo(page, 'integer');
  await expect(save(page)).toBeDisabled();
  await expect(would(page)).toHaveCount(0);
  await option(page).click();
  await expect(would(page).getByRole('heading', { name: 'Changes in this schema: 3' })).toBeVisible();
  await expect(would(page)).toContainText('Refund / note');
  await expect(would(page)).toContainText('Price / note');
  const who = would(page).getByRole('list', { name: 'Affected mappings and integrations' });
  await expect(who.getByRole('listitem')).toHaveCount(3);
  await expect(who).toContainText('Text to note mapping fills note: 1 new problem');
  await expect(who).toContainText('Returns integration describes a message with Refund, which has it inside, and has the mapping Text to note: 1 new problem');
  await expect(who).toContainText('Archive integration');
  await expect(would(page)).toContainText('Only the project that is open was looked at');
  await expect(who).toContainText('If it still fits is not certain');
  await expect(would(page).getByRole('list', { name: 'New findings' })).toContainText('Text to note');
  await expect(would(page)).not.toContainText('not in this schema');
  // Nothing is chosen for the architect.
  const sure = would(page).getByRole('checkbox', { name: /^I have seen what the checker says/ });
  await expect(sure).not.toBeChecked();
  await expect(apply(page)).toBeDisabled();
  await axe(page);
  await would(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(would(page)).toHaveCount(0);
  await expect(save(page)).toBeDisabled();
  await option(page).click();
  await expect(sure).not.toBeChecked();
  await sure.check();
  await apply(page).click();
  await expect(save(page)).toBeEnabled();
  // The file says itself who is affected by what is written in it.
  const files = page.getByRole('region', { name: 'Files' });
  await files.getByText('3 mappings and integrations affected').click();
  await expect(files.getByRole('button', { name: 'Text to note' })).toBeVisible();
  await expect(files.getByRole('button', { name: 'Archive' })).toBeVisible();
  const now = await bytes(page), want = JSON.parse(text);
  want.$defs.Price.properties.note = { type: 'integer' };
  expect(JSON.parse(now)).toEqual(want);
  // One step back, for the three fields and the decision, and one step forward.
  const tab = page.getByRole('tab', { name: /^shop\b/ }).first(), exporting = page.getByRole('tab', { name: 'Export: shop' });
  await tab.click();
  await page.getByRole('button', { name: /^Undo decision about/ }).click();
  await exporting.click();
  await expect(save(page)).toBeDisabled();
  await expect(option(page)).toHaveCount(1);
  await tab.click();
  await page.getByRole('button', { name: /^Redo decision about/ }).click();
  await exporting.click();
  await expect(save(page)).toBeEnabled();
  expect(await bytes(page)).toBe(now);
  // Saved, and read from the folder again.
  await page.getByRole('button', { name: /^Save \d files$/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const after = await read(page);
  for (const [f, t] of Object.entries(before)) if (!/\.(udm|source)\.json$/.test(f)) expect(after[f], f).toBe(t);
  expect(ids(after[udmFile])).toEqual(ids(before[udmFile]));
  await page.reload();
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('tab', { name: /^shop\b/ }).first().click();
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(save(page)).toBeEnabled();
  expect(await bytes(page)).toBe(now);
});

test('a use that was not imported has to be acknowledged, with the keyboard only', async ({ page }) => {
  await start(page, schema({ Coupon: { type: 'object', properties: { gives: { $ref: '#/$defs/Discount' } } } }), 'Order');
  await noteTo(page, 'any');
  await option(page).press('Enter');
  await expect(option(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(would(page).getByRole('heading', { name: 'Used in the original, but not in this schema: 3' })).toBeVisible();
  const list = would(page).getByRole('list', { name: /^Used in the original/ }), seen = would(page).getByRole('checkbox', { name: 'I have seen that these 3 uses change too' });
  await expect(list).toContainText(/Refund, .*shop\.json, line \d+/);
  await expect(list).toContainText(/Coupon, .*line \d+: was not imported, uses it over Discount/);
  await expect(seen).not.toBeChecked();
  await expect(apply(page)).toBeDisabled();
  await expect(would(page)).toContainText('Confirm the uses that this schema does not show first');
  await axe(page);
  // The place can be looked at, and nothing is lost.
  await list.getByRole('button', { name: /line \d+$/ }).first().press('Enter');
  await expect(page.getByRole('tab', { selected: true })).toContainText('shop.json');
  await page.getByRole('tab', { name: 'Export: shop' }).click();
  await expect(seen).not.toBeChecked();
  await seen.press('Space');
  await expect(seen).toBeChecked();
  const sure = would(page).getByRole('checkbox', { name: /^I have seen what the checker says/ });
  if (await sure.count()) { await expect(apply(page)).toBeDisabled(); await sure.press('Space'); }
  await apply(page).press('Enter');
  await expect(save(page)).toBeEnabled();
  expect(JSON.parse(await bytes(page)).$defs.Price.properties.note).toEqual({ type: ['string', 'number', 'boolean', 'object', 'array'] });
  await axe(page);
});

test('a confirmation counts only for the list that was seen', async ({ page }) => {
  await start(page, schema(), 'Order');
  await noteTo(page, 'integer');
  await option(page).click();
  const seen = would(page).getByRole('checkbox', { name: /^I have seen that/ }), sure = would(page).getByRole('checkbox', { name: /^I have seen what the checker says/ });
  await seen.check();
  await sure.check();
  await expect(apply(page)).toBeEnabled();
  // The change is saved without the decision. Then somebody adds a second mapping that gets a problem too.
  await page.getByRole('button', { name: /^Save( \d files)?$/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const all = await read(page), file = 'm/shop.bmdl.json', doc = JSON.parse(all[file]);
  doc.mappings.push({ ...structuredClone(doc.mappings[0]), id: 'map_more', name: 'Another one', operations: [{ ...doc.mappings[0].operations[0], id: 'op_2' }] });
  await put(page, { [file]: JSON.stringify(doc) });
  await expect(apply(page)).toBeEnabled();
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(option(page)).toHaveCount(1);
  if (await option(page).getAttribute('aria-expanded') !== 'true') await option(page).click();
  await expect(sure).toHaveAccessibleName(/2 new problems/);
  await expect(sure).not.toBeChecked();
  await expect(seen).not.toBeChecked();
  await expect(apply(page)).toBeDisabled();
});

test('with very many parts the numbers are complete, and the window can be used, also in the dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await start(page, schema(Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`Kind${i}`, { type: 'object', allOf: [ref], properties: { x: T } }]))));
  await noteTo(page, 'boolean');
  await option(page).press('Enter');
  await expect(would(page).getByRole('heading', { name: 'Changes in this schema: 233' })).toBeVisible();
  const group = would(page).locator('details').filter({ hasText: '233 fields and definitions' });
  await expect(group).not.toHaveAttribute('open', '');
  await axe(page);
  await group.locator('summary').press('Enter');
  await expect(group).toContainText('and 33 more');
  await expect(would(page).getByRole('button', { name: 'Cancel' })).toBeEnabled();
  await would(page).getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(would(page)).toHaveCount(0);
});
