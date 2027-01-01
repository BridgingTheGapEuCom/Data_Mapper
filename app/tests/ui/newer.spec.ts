import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// A schema is imported and changed by hand. Then its source publishes a newer file, and the changes are kept.

type Props = Record<string, object>;
const T = { type: 'string' }, upload = (name: string, text: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
const json = (properties: Props, more: object = {}) => upload('order.json', `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Order', type: 'object', properties, ...more }, null, 2)}\n`);
const V1 = json({ id: T, note: { ...T, description: 'Old note' }, kind: { ...T, description: 'Old kind' }, fax: { ...T, description: 'Old fax' } });
const V2 = json({ id: T, note: { ...T, maxLength: 9, description: 'Old note' }, kind: { ...T, description: 'New kind' }, telefax: { ...T, description: 'Old fax' }, town: T });
async function open(page: Page, before = false) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Open folder' }).click();
  // The list stays open from the last time.
  if (!before) await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
}
const read = (page: Page): Promise<Record<string, string>> => page.evaluate(async () => {
  const out: Record<string, string> = {}, walk = async (dir: FileSystemDirectoryHandle, at: string): Promise<void> => { for await (const [n, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`); else out[at + n] = await (await (h as FileSystemFileHandle).getFile()).text(); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('shop'), '');
  return out;
});
const form = (page: Page) => page.locator('.document:not(.away)'), go = (page: Page) => form(page).getByRole('button', { name: 'Import', exact: true });
async function choose(page: Page, file: ReturnType<typeof upload>) {
  const chooser = page.waitForEvent('filechooser');
  await form(page).getByRole('button', { name: 'Choose files', exact: true }).click();
  await (await chooser).setFiles(file);
}
async function confirm(page: Page) { const box = form(page).getByRole('checkbox', { name: /^I have seen/ }); if (await box.count()) await box.check(); }
async function first(page: Page, file = V1) {
  await open(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, file);
  await expect(go(page)).toBeVisible();
  await confirm(page);
  await go(page).click();
  await expect(page.getByRole('tab', { name: /^order ?, not saved/ })).toBeVisible();
}
const row = (page: Page, name: string) => form(page).getByRole('treeitem', { name: new RegExp(`^${name}\\b`) }).first();
async function change(page: Page, name: string, label: 'Name' | 'Description', value: string) { await row(page, name).click(); await page.getByLabel(label, { exact: true }).fill(value); await page.getByLabel(label, { exact: true }).press('Tab'); }
const about = async (page: Page) => { const b = form(page).getByRole('button', { name: 'About this schema' }); if (await b.count()) await b.click(); };
async function newer(page: Page, file = V2) { await about(page); await page.getByRole('button', { name: 'Import a newer version' }).click(); await choose(page, file); await expect(go(page)).toBeVisible(); }
const changes = (page: Page) => page.getByRole('region', { name: /^Compared with/ }), asks = (page: Page) => changes(page).getByRole('region', { name: 'To decide' }), question = (page: Page, name: string) => asks(page).getByRole('group', { name: new RegExp(`^Order / ${name}:`) });
const group = (page: Page, title: string) => changes(page).getByRole('group').filter({ hasText: new RegExp(`^${title}`) });
const accessible = async (page: Page) => { for (const colorScheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme }); expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]); } };
async function edited(page: Page) { await first(page); await change(page, 'note', 'Description', 'My note'); await change(page, 'kind', 'Description', 'My kind'); await change(page, 'fax', 'Description', 'My fax'); }
const fields = (text: string) => Object.fromEntries((JSON.parse(text) as { definitions: { type: { object?: { elements: { id: string; name: string; description?: string }[] } } }[] }).definitions.flatMap(d => d.type.object?.elements ?? []).map(e => [e.name, e]));

test('changes made by hand stay, questions are answered with the keyboard, and everything is there after saving', async ({ page }) => {
  await edited(page);
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const before = await read(page);
  await newer(page);
  await expect(asks(page)).toContainText('To decide: 0 of 2 answered');
  await expect(question(page, 'kind')).toContainText('You changed it, and the new file is different too. Before: "Old kind"');
  await expect(asks(page).getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(group(page, 'Your changes that stay')).toContainText('Order / note');
  await expect(group(page, 'New:')).toContainText('Order / town');
  await expect(go(page)).toBeDisabled();
  await expect(form(page)).toContainText('Answer 2 questions first');
  await accessible(page);
  await question(page, 'kind').getByRole('radio').first().focus();
  await page.keyboard.press('Space');
  await expect(question(page, 'kind').getByRole('radio', { name: 'Keep what the schema says: "My kind"' })).toBeChecked();
  await expect(question(page, 'kind').getByRole('radio').first()).toBeFocused();
  await expect(form(page)).toContainText('Answer 1 question first');
  await page.keyboard.press('ArrowDown');
  await expect(question(page, 'kind').getByRole('radio', { name: 'Take the new file: "New kind"' })).toBeChecked();
  await page.keyboard.press('ArrowUp');
  // The field is not gone: it has another name. So its question goes away.
  await changes(page).getByRole('button', { name: 'Order / fax is now…' }).press('Enter');
  await changes(page).getByLabel('What Order / fax is now').selectOption('Order / telefax');
  await expect(asks(page)).toContainText('To decide: 1 of 1 answered');
  await expect(changes(page)).toContainText('Decided: 1');
  await expect(group(page, 'Your changes that stay: 3')).toBeVisible();
  await confirm(page);
  await go(page).press('Enter');
  await expect(page.locator('footer')).toContainText('order-0.2.udm.json');
  await page.getByRole('button', { name: /^Undo import of/ }).click();
  await expect(page.getByRole('treeitem', { name: /order-0\.2/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await newer(page);
  await question(page, 'kind').getByRole('radio').first().check();
  await changes(page).getByRole('button', { name: 'Order / fax is now…' }).click();
  await changes(page).getByLabel('What Order / fax is now').selectOption('Order / telefax');
  await confirm(page);
  await go(page).click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const after = await read(page), [was, now] = ['schemas/order.udm.json', 'schemas/order-0.2.udm.json'].map(p => fields(after[p]));
  for (const [path, text] of Object.entries(before)) expect(after[path], path).toBe(text);
  expect(Object.keys(now)).toEqual(['id', 'note', 'kind', 'telefax', 'town']);
  expect([now.note, now.kind, now.telefax].map(f => f.description)).toEqual(['My note', 'My kind', 'My fax']);
  expect(now.telefax.id).toBe(was.fax.id);
  // Open again: the changes are still changes, and are written into the new file.
  await open(page, true);
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: /0\.2/ }).first().click();
  await about(page);
  await expect(form(page)).toContainText('3 changes since the import');
  await page.getByRole('button', { name: 'Export this schema' }).click();
  const copy = form(page).getByRole('button', { name: 'Save a copy' });
  await expect(copy).toBeEnabled();
  const download = page.waitForEvent('download');
  await copy.click();
  expect(fs.readFileSync(await (await download).path(), 'utf8')).toBe(V2.buffer.toString().replace('Old note', 'My note').replace('New kind', 'My kind').replace('Old fax', 'My fax'));
});

test('something that is gone can be kept or removed, and the result shows it at once', async ({ page }) => {
  await edited(page);
  await newer(page);
  await question(page, 'fax').getByRole('radio', { name: /^Keep it/ }).check();
  await expect(row(page, 'fax')).toBeVisible();
  await question(page, 'fax').getByRole('radio', { name: 'Remove it' }).check();
  await expect(row(page, 'fax')).toHaveCount(0);
  await expect(group(page, 'Gone: 1')).toContainText('Order / fax');
});

test('the schema can be changed while the page is open, and an answer does not count for another question', async ({ page }) => {
  await edited(page);
  await newer(page);
  await question(page, 'kind').getByRole('radio').first().check();
  await expect(asks(page)).toContainText('1 of 2 answered');
  await page.getByRole('tab', { name: /^order\b/ }).click();
  await change(page, 'kind', 'Description', 'Another kind');
  await page.getByRole('tab', { name: /^New version/ }).click();
  await expect(asks(page)).toContainText('0 of 2 answered');
  await expect(question(page, 'kind')).toContainText('"Another kind"');
});

test('without changes, nothing is asked and the new version is the new file', async ({ page }) => {
  const defs = (more: object) => ({ $defs: { Address: { type: 'object', properties: { city: T, ...more } }, Extra: { type: 'object', properties: { x: T } } } });
  await first(page, json({ to: { $ref: '#/$defs/Address' } }, defs({})));
  await row(page, 'Order').press('ArrowRight');
  await newer(page, json({ to: { $ref: '#/$defs/Address' } }, defs({ zip: T })));
  await expect(changes(page)).toContainText('Nothing was changed by hand since the import.');
  await expect(asks(page)).toHaveCount(0);
  await expect(group(page, 'New: 1')).toContainText('Address / zip');
  await expect(changes(page)).not.toContainText('Gone');
  await expect(go(page)).toBeEnabled();
});

test('what was taken over is taken over again, also if it was renamed by hand', async ({ page }) => {
  const file = (more: object) => json({ to: { $ref: '#/$defs/Address' } }, { $defs: { Address: { type: 'object', properties: { city: T, ...more } }, Extra: { type: 'object', properties: { x: T } } } }), take = (name: string) => form(page).getByRole('region', { name: 'Take over' }).getByRole('checkbox', { name, exact: true });
  await open(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, file({}));
  for (const name of ['Order', 'Extra']) await take(name).uncheck();
  await expect(row(page, 'Order')).toHaveCount(0);
  await confirm(page);
  await go(page).click();
  await change(page, 'Address', 'Name', 'Place');
  await newer(page, file({ zip: T }));
  await expect(take('Address')).toBeChecked();
  for (const name of ['Order', 'Extra']) await expect(take(name)).not.toBeChecked();
  await expect(group(page, 'Your changes that stay: 1')).toContainText('is called Place now');
  await expect(group(page, 'New: 1')).toContainText('Place / zip');
  await expect(asks(page)).toHaveCount(0);
});

test('another format: the page says that changes are not kept', async ({ page }) => {
  await edited(page);
  await newer(page, upload('order.xsd', '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="Order"><xs:complexType><xs:sequence><xs:element name="id" type="xs:string"/></xs:sequence></xs:complexType></xs:element></xs:schema>'));
  await expect(changes(page)).toContainText('The new file has another format than the original of this schema, so the two cannot be brought together. Your changes are not kept.');
  await expect(changes(page).getByRole('button', { name: 'Connect with the original' })).toHaveCount(0);
  await expect(asks(page)).toHaveCount(0);
  await accessible(page);
});

test('without links, the page says so and leads to connecting; after that, changes are kept', async ({ page }) => {
  await edited(page);
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  await page.evaluate(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shop')).getDirectoryHandle('schemas'), file = await dir.getFileHandle('order.udm.json'), doc = JSON.parse(await (await file.getFile()).text());
    delete doc.source.links;
    const out = await file.createWritable(); await out.write(JSON.stringify(doc, null, 2)); await out.close();
  });
  await open(page, true);
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: /^order/i }).first().click();
  await newer(page);
  await expect(changes(page)).toContainText('This schema has no links to an original, so it is not known what was changed by hand. Your changes are not kept.');
  await accessible(page);
  await changes(page).getByRole('button', { name: 'Connect with the original' }).press('Enter');
  const connect = form(page).getByRole('button', { name: 'Connect', exact: true });
  await expect(connect).toBeEnabled();
  await connect.click();
  await page.getByRole('tab', { name: /^New version/ }).click();
  await expect(asks(page)).toContainText('0 of 2 answered');
  await expect(changes(page)).not.toContainText('not kept');
});

const api = (note: object, more: object = {}) => upload('order.json', JSON.stringify({ openapi: '3.1.0', info: { title: 'Shop', version: '1' }, paths: { '/o': { get: { responses: { 200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } } } } } }, components: { schemas: { Order: { type: 'object', properties: { id: T, note, ...more } } } } }, null, 2));
const xsd = (note: string, more = '') => upload('order.xsd', `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">\n  <xs:element name="Order"><xs:complexType><xs:sequence>\n    <xs:element name="id" type="xs:string"/>\n    <xs:element name="note" type="xs:string"><xs:annotation><xs:documentation>${note}</xs:documentation></xs:annotation></xs:element>${more}\n  </xs:sequence></xs:complexType></xs:element>\n</xs:schema>\n`);
for (const [format, one, two] of [
  ['OpenAPI', api({ ...T, description: 'Old' }), api({ ...T, description: 'New' }, { town: T })],
  ['XSD', xsd('Old'), xsd('New', '\n    <xs:element name="town" type="xs:string"/>')],
] as const) test(`the same for ${format}`, async ({ page }) => {
  await first(page, one);
  if (!await row(page, 'note').count()) await row(page, 'Order').press('ArrowRight');
  await change(page, 'note', 'Description', 'Mine');
  await newer(page, two);
  await expect(asks(page)).toContainText('0 of 1 answered');
  await expect(changes(page)).not.toContainText('Gone');
  await asks(page).getByRole('radio', { name: 'Keep what the schema says: "Mine"' }).check();
  await expect(group(page, 'Your changes that stay: 1')).toBeVisible();
  await confirm(page);
  await go(page).click();
  await expect(page.locator('footer')).toContainText('order-0.2.udm.json');
  await expect(page.locator('footer')).toContainText('0 errors');
});
