import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { exportSchema } from '../../src/domain/convert/convert';
import type { UdmDocument } from '../../src/domain/formats';

const samples = path.resolve(import.meta.dirname, '../samples'), orders = path.join(samples, 'orders'), main = path.join(orders, 'schemas/orders.json'), types = path.join(orders, 'common/types.yaml');

/** An empty project in the private file system of the browser, which gives the same kind of folder as the disk. */
async function open(page: Page, name = 'shop') {
  await page.addInitScript(n => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle(n, { create: true }) }), name);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
}
const inFolder = (page: Page) => page.evaluate(async () => {
  const found: Record<string, number[]> = {};
  async function visit(dir: FileSystemDirectoryHandle, at: string) { for await (const [n, h] of dir.entries()) if (h.kind === 'directory') await visit(h as FileSystemDirectoryHandle, `${at}${n}/`); else found[at + n] = [...new Uint8Array(await (await (h as FileSystemFileHandle).getFile()).arrayBuffer())]; }
  await visit(await (await navigator.storage.getDirectory()).getDirectoryHandle('shop'), '');
  return found;
});
async function choose(page: Page, button: string, files: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button, exact: true }).click();
  await (await chooser).setFiles(files);
}
const start = async (page: Page) => { await open(page); await page.getByRole('button', { name: 'Import', exact: true }).click(); };
const form = (page: Page) => page.locator('.document:not(.away)');
const seen = (page: Page) => form(page).getByRole('checkbox', { name: /^I have seen/ });
const go = (page: Page) => form(page).getByRole('button', { name: 'Import', exact: true });

test('a schema is imported, saved with its originals byte by byte, and can be opened again', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', r => { if (!r.url().startsWith('http://localhost:4179') && !r.url().startsWith('blob:')) outside.push(r.url()); });
  await start(page);
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeFocused();
  await choose(page, 'Choose a folder', orders);
  await expect(go(page)).toHaveCount(0);
  await page.getByLabel('Main file').selectOption('schemas/orders.json');
  const report = page.getByRole('region', { name: 'Report' });
  await expect(report.getByRole('heading')).toContainText(/facts preserved · 1 lost/);
  await expect(go(page)).toBeEnabled();
  await expect(seen(page)).toHaveCount(0);
  await page.getByLabel('Name', { exact: true }).fill('Shop orders');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await go(page).click();
  await expect(page.getByRole('tab')).toHaveCount(1);
  await expect(page.getByRole('tab', { name: /^Shop orders ?, not saved/ })).toBeFocused();
  expect(await inFolder(page)).toEqual({});
  await page.getByRole('button', { name: 'Save 4 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const files = await inFolder(page), at = 'schemas/originals/shop-orders-0.1/';
  expect(Object.keys(files).sort()).toEqual([`${at}common/types.yaml`, `${at}schemas/orders.json`, 'schemas/shop-orders.source.json', 'schemas/shop-orders.udm.json']);
  expect(files[`${at}schemas/orders.json`]).toEqual([...fs.readFileSync(main)]);
  expect(files[`${at}common/types.yaml`]).toEqual([...fs.readFileSync(types)]);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('footer')).toContainText('0 errors0 warnings');
  await page.getByRole('button', { name: 'orders.json' }).click();
  await expect(page.getByRole('region', { name: /^Content of/ })).toContainText('An order of the shop');
  await page.getByRole('navigation').getByRole('button', { name: 'Example payloads' }).click();
  await expect(page.getByRole('region', { name: 'Example payloads' })).toContainText('Nothing to show');
  expect(outside).toEqual([]);
});

test('originals in any encoding keep their bytes, and undo takes the whole import back', async ({ page }) => {
  await start(page);
  const text = '{\r\n\t"$schema": "https://json-schema.org/draft/2020-12/schema",\r\n  "type":"object",  "properties": { "ząb": {"type":"string"} }\r\n}', utf16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(text, 'utf16le')]);
  await choose(page, 'Choose files', { name: 'a.json', mimeType: 'application/json', buffer: utf16 });
  await go(page).click();
  await expect(page.getByRole('treeitem', { name: /^ząb/ })).toBeVisible();
  await page.getByRole('button', { name: /^Undo import of a/ }).click();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, 'Choose files', { name: 'a.json', mimeType: 'application/json', buffer: utf16 });
  await go(page).click();
  await page.getByRole('button', { name: 'Save 3 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  expect((await inFolder(page))['schemas/originals/a-0.1/a.json']).toEqual([...utf16]);
});

test('an original that is in the folder already is never overwritten, and the schema is not written', async ({ page }) => {
  await start(page);
  await choose(page, 'Choose files', path.join(samples, 'simple.json'));
  await go(page).click();
  await page.evaluate(async () => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('shop');
    for (const s of ['schemas', 'originals', 'simple-0.1']) dir = await dir.getDirectoryHandle(s, { create: true });
    const out = await (await dir.getFileHandle('simple.json', { create: true })).createWritable(); await out.write('mine'); await out.close();
  });
  await page.getByRole('button', { name: 'Save 3 files' }).click();
  await expect(page.getByRole('alert')).toContainText('is in the folder already, and an original is not overwritten');
  expect(await inFolder(page)).toEqual({ 'schemas/originals/simple-0.1/simple.json': [...Buffer.from('mine')] });
});

test('a missing file is named and can be added; the main file is asked for only when it is not clear', async ({ page }) => {
  await start(page);
  await choose(page, 'Choose files', main);
  await expect(page.getByRole('list', { name: 'Missing files' })).toContainText('../common/types.yaml is needed by orders.json and not there');
  await expect(go(page)).toBeDisabled();
  await expect(go(page)).toHaveAccessibleDescription(/blocking/);
  await expect(seen(page)).toHaveCount(0);
  // Without what needs it, the rest can be taken over. Everything that leads to it is needed too.
  await choose(page, 'Add files', types);
  await expect(page.getByRole('list', { name: 'Missing files' })).toHaveCount(0);
  await expect(page.getByText('The 2 originals are kept unchanged')).toBeVisible();
  await choose(page, 'Other files', [main, types]);
  await expect(page.getByLabel('Main file')).toHaveValue('');
});

test('only significant differences are confirmed, and another choice needs another look', async ({ page }) => {
  await start(page);
  const s = (more: object) => ({ type: 'string', ...more }), file = { $schema: 'https://json-schema.org/draft/2020-12/schema', $defs: { Plain: { type: 'object', properties: { a: s({}) } }, Remark: { type: 'object', properties: { a: s({ title: 'x' }) } }, Limit: { type: 'object', properties: { a: s({ not: { const: 'x' } }) } } } };
  await choose(page, 'Choose files', { name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await seen(page).check();
  await expect(go(page)).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Limit' }).uncheck();
  await expect(seen(page)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('1 lost');
  await expect(go(page)).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Limit' }).check();
  await expect(seen(page)).not.toBeChecked();
  await expect(go(page)).toBeDisabled();
  await page.getByRole('button', { name: 'None' }).click();
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('Choose what to take over');
  await page.getByRole('checkbox', { name: 'Plain' }).check();
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('Nothing is changed or lost');
});

test('what the original keeps is shown, and needs no confirmation', async ({ page }) => {
  await start(page);
  const file = (more: object) => ({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'A', type: 'object', properties: { a: { type: 'string', markdownDescription: 'x' }, ...more }, additionalProperties: false })) });
  await choose(page, 'Choose files', file({}));
  const report = page.getByRole('region', { name: 'Report' });
  await expect(report).toContainText('UDM cannot say that an object has no other fields');
  await expect(report).toContainText('only the original says it');
  await expect(report).toContainText('"markdownDescription" is not a word of JSON Schema');
  await expect(report).not.toContainText('changes the meaning');
  await expect(seen(page)).toHaveCount(0);
  await expect(go(page)).toBeEnabled();
  // A note leads to its field.
  await report.getByRole('button', { name: 'A / a', exact: true }).click();
  await expect(page.getByRole('tree', { name: 'Result' }).getByRole('treeitem', { name: /^a, .*lost/ })).toBeFocused();
  // Something that an architect has to know is still confirmed, and only that is counted.
  await choose(page, 'Other files', file({ l: { type: 'array', items: { type: 'string' }, contains: { const: 'x' } } }));
  await expect(page.getByLabel('I have seen the difference that changes the meaning')).not.toBeChecked();
  await expect(go(page)).toBeDisabled();
});

test('a schema is exported as a copy, with the same confirmation, and the project stays as it is', async ({ page }) => {
  await start(page);
  await choose(page, 'Choose files', path.join(samples, 'simple.json'));
  await go(page).click();
  await page.getByRole('button', { name: 'Save 3 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const before = await inFolder(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await page.getByRole('radio', { name: 'Another format' }).check();
  const save = page.getByRole('button', { name: 'Save a copy' });
  await expect(save).toBeEnabled();
  await expect(page.getByText('imported from simple.json. That file stays the authority')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel('Start with').selectOption('Customer');
  await expect(page.getByRole('region', { name: 'Exported schema' })).toContainText('"$ref": "#/$defs/Customer"');
  const download = page.waitForEvent('download');
  await save.click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('simple-0.1.generated.schema.json');
  expect(JSON.parse(fs.readFileSync(await file.path(), 'utf8'))).toMatchObject({ $comment: 'Generated from "simple" 0.1. Not the original contract.', $defs: { Customer: { required: ['id'] } } });
  expect(await inFolder(page)).toEqual(before);
  // A mark that JSON Schema does not have needs a look.
  await page.getByRole('tab', { name: 'simple', exact: true }).click();
  await page.getByRole('treeitem', { name: /^Customer/ }).press('ArrowRight');
  await page.getByRole('treeitem', { name: /^email/ }).click();
  await page.getByLabel('Sensitive').selectOption('Yes');
  await page.getByRole('tab', { name: 'Export: simple' }).click();
  await expect(save).toBeDisabled();
  await page.getByRole('region', { name: 'Report' }).getByRole('button', { name: 'Customer / email' }).click();
  await expect(page.getByRole('treeitem', { name: /^email/ }).first()).toBeFocused();
  await page.getByRole('tab', { name: 'Export: simple' }).click();
  await seen(page).check();
  await expect(save).toBeEnabled();
});

test('an imported XSD is exported as XSD and as OpenAPI, with the keyboard, and with its namespace', async ({ page }) => {
  await start(page);
  await choose(page, 'Choose a folder', path.join(samples, 'orders-xsd'));
  await page.getByLabel('Main file').selectOption('orders.xsd');
  await seen(page).check();
  await go(page).click();
  await page.getByRole('button', { name: 'Export this schema' }).press('Enter');
  const text = page.getByRole('region', { name: 'Exported schema' }), save = page.getByRole('button', { name: 'Save a copy' }), format = page.getByLabel('Format', { exact: true });
  await expect(page.getByRole('radio', { name: 'Updated original: XSD, 3 files' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await format.selectOption('XSD, made new from UDM');
  await expect(page.getByLabel('Namespace', { exact: true })).toHaveValue('http://shop.example.test/orders');
  await page.getByLabel('Start with').selectOption({ label: 'Order' });
  await expect(text).toContainText('targetNamespace="http://shop.example.test/orders"');
  await expect(text).toContainText('<xs:element name="Order"');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await expect(save).toBeDisabled();
  await seen(page).press('Space');
  await expect(save).toBeEnabled();
  // Another namespace is not another difference, so the confirmation stays. A wrong one is refused.
  await page.getByLabel('Namespace', { exact: true }).fill('urn:a b');
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('without spaces');
  await expect(save).toBeDisabled();
  await page.getByLabel('Namespace', { exact: true }).fill('urn:other');
  await expect(text).toContainText('xmlns:tns="urn:other"');
  await seen(page).check();
  let download = page.waitForEvent('download');
  await save.press('Enter');
  expect((await download).suggestedFilename()).toBe('orders-0.1.generated.xsd');
  await format.selectOption('OpenAPI');
  await expect(page.getByLabel('Namespace', { exact: true })).toHaveCount(0);
  await expect(text).toContainText('"openapi": "3.1.0"');
  await expect(page.getByText('It describes no interface.', { exact: false }).first()).toBeVisible();
  await page.getByLabel('Written as').selectOption('YAML');
  await expect(text).toContainText('openapi: 3.1.0');
  await seen(page).check();
  download = page.waitForEvent('download');
  await save.press('Enter');
  const file = await download;
  expect(file.suggestedFilename()).toBe('orders-0.1.generated.openapi.yaml');
  expect(fs.readFileSync(await file.path(), 'utf8')).toMatch(/^openapi: 3\.1\.0\n/);
});

const json = (name: string, v: unknown) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v)) });
const inReport = (page: Page) => form(page).getByRole('region', { name: 'Report' });

test('what a file does not say is asked, and one of too many alternatives can be chosen in the report', async ({ page }) => {
  await start(page);
  await choose(page, 'Choose files', json('a.json', { type: 'object', properties: { size: { oneOf: [{ type: 'string', title: 'Text' }, { type: 'object', title: 'Measures', properties: { height: { type: 'number' } } }] }, part: { oneOf: Array.from({ length: 21 }, (_, i) => ({ type: 'object', title: `Part ${i}`, properties: { [`only${i}`]: { type: 'string' } } })) }, kind: { const: 'x' } } }));
  await expect(inReport(page)).toContainText('does not say which version of JSON Schema');
  await page.getByLabel('Version of JSON Schema').selectOption('Draft 7');
  await expect(inReport(page)).toContainText('These are 21 alternatives without a common field');
  await expect(go(page)).toBeDisabled();
  const pick = page.getByLabel('What to take over for a / part');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await pick.selectOption('Part 3');
  await expect(inReport(page)).toContainText('Only the alternative "Part 3" was taken over');
  await expect(page.getByRole('treeitem', { name: /^part, object/ })).toBeVisible();
  // Several kinds are no question. Both are there.
  await expect(page.getByRole('treeitem', { name: /^size, Text or Measures/ })).toBeVisible();
  await seen(page).check();
  await expect(go(page)).toBeEnabled();
});

const examples = path.resolve(import.meta.dirname, '../../../mapping_rules_format/bmdl-draft/customer-integration/schemas/system-customers.udm.json');
test('a newer version keeps the IDs of what is the same; for the rest the architect decides', async ({ page }) => {
  const doc = JSON.parse(fs.readFileSync(examples, 'utf8')) as UdmDocument, before = JSON.stringify(doc), next = JSON.parse(exportSchema({ format: 'json-schema', doc }).result!);
  const definition = 'Customer', old = 'addresses', body = (next.$defs as Record<string, { properties: Record<string, unknown>; required?: string[] }>)[definition];
  body.properties = Object.fromEntries(Object.entries(body.properties).map(([k, v]) => [k === old ? 'renamed' : k, v])); body.required = body.required?.map(r => r === old ? 'renamed' : r); body.properties.added = { type: 'string' };
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('treeitem', { name: /system-customers\.udm\.json/ }).click();
  await page.getByRole('button', { name: 'Import a newer version' }).click();
  await choose(page, 'Choose files', json('system.json', next));
  const changes = page.getByRole('region', { name: /^Compared with/ }), at = `${definition} / ${old}`;
  // What is inside of it is named too, because mappings use it.
  await expect(changes).toContainText(/Gone: [2-9]/);
  await expect(changes).toContainText('New: 2');
  // It is used, so it has to be confirmed.
  await expect(inReport(page)).toContainText('Mappings or integrations use it');
  await expect(go(page)).toBeDisabled();
  await changes.getByRole('button', { name: new RegExp(`^${at}, used by`) }).click();
  await expect(changes.getByRole('list', { name: `What uses ${at}` }).getByRole('listitem').first()).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await changes.getByRole('button', { name: `${at} is now…` }).press('Enter');
  const now = changes.getByLabel(`What ${at} is now`);
  await expect(now).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(changes.getByRole('button', { name: `${at} is now…` })).toBeFocused();
  await page.keyboard.press('Enter');
  await now.selectOption(`${definition} / renamed`);
  await expect(changes).toContainText('Decided: 1');
  await expect(changes.getByRole('button', { name: /^Take back/ })).toBeFocused();
  await expect(changes).toContainText('is called renamed now');
  await expect(changes).not.toContainText('Gone');
  await expect(inReport(page)).not.toContainText('Mappings or integrations use it');
  await expect(page.getByRole('textbox', { name: 'New version' })).toHaveValue(/^\d+\.\d+$/);
  const version = await page.getByRole('textbox', { name: 'New version' }).inputValue();
  await expect(page.getByLabel('New file')).toHaveValue(new RegExp(`system-customers-${version.replace('.', '\\.')}\\.udm\\.json$`));
  if (await seen(page).count()) await seen(page).check();
  await go(page).click();
  await expect(page.locator('footer')).toContainText(`system-customers-${version}.udm.json`);
  await expect(page.locator('footer')).toContainText('0 errors');
  expect(fs.readFileSync(examples, 'utf8')).toContain(doc.id); expect(JSON.stringify(doc)).toBe(before);
});

test('an OpenAPI file is imported, and its operations become interfaces in the same step', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, 'Choose a folder', path.join(samples, 'shop'));
  await page.getByLabel('Main file').selectOption('shop.yaml');
  await expect(form(page).getByText('OpenAPI 3.1')).toBeVisible();
  const take = page.getByRole('region', { name: 'Take over' });
  await expect(take.getByRole('checkbox')).toHaveCount(8);
  await expect(inReport(page)).toContainText('Only JSON and XML can be mapped');
  await take.getByRole('checkbox', { name: 'GET /orders/{orderId}/invoice' }).press('Space');
  await expect(page.getByText('Add the 3 operations as interfaces of')).toBeVisible();
  await expect(inReport(page)).not.toContainText('Only JSON and XML can be mapped');
  const system = page.getByLabel('Add the 3 operations as interfaces of');
  await expect(system).toHaveValue('');
  await system.selectOption({ label: 'Billing System API' });
  await expect(page.getByLabel('Name of the system')).toHaveCount(0);
  await system.selectOption({ index: await system.locator('option').evaluateAll(all => all.findIndex(o => o.textContent === 'A new system')) });
  await page.getByLabel('Name of the system').fill('Shop');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // The buttons stay in sight in a low window.
  await page.setViewportSize({ width: 1000, height: 640 });
  await expect(go(page)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByLabel('New file').fill('bmdl-draft/customer-integration/schemas/shop.udm.json');
  await go(page).press('Enter');
  await expect(page.getByRole('tab', { name: /^shop ?, not saved/ })).toBeVisible();
  await expect(page.locator('footer')).toContainText('0 errors');
  await page.getByRole('navigation').getByRole('button', { name: 'Integrations' }).click();
  await page.getByRole('treeitem', { name: /CRM customer to Billing/ }).first().click();
  await expect(page.locator('footer')).toContainText('0 errors');
  // No call uses the new interfaces yet, so they are in the list of all systems.
  await page.getByRole('button', { name: /^Systems \(/ }).click();
  const shop = page.getByRole('treeitem', { name: /^Shop, not used/ });
  await shop.click();
  await shop.press('ArrowRight');
  await expect(page.getByRole('treeitem', { name: /^Create an order, REST/ })).toBeVisible();
  // One step made both files, so one undo takes both back.
  await page.getByRole('tab', { name: /^shop/ }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('tab', { name: /^shop/ })).toHaveCount(0);
  await page.getByRole('tab', { name: /^CRM customer/ }).click();
  await expect(page.getByRole('treeitem', { name: /^Shop, not used/ })).toHaveCount(0);
  await expect(page.getByRole('treeitem', { name: /^Billing System API/ })).toBeVisible();
});

test('an XSD in several files is imported, with the keyboard, and its originals are kept', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, 'Choose a folder', path.join(samples, 'orders-xsd'));
  await page.getByLabel('Main file').selectOption('orders.xsd');
  await expect(form(page).getByText('XSD', { exact: true })).toBeVisible();
  const take = page.getByRole('region', { name: 'Take over' });
  await expect(take.getByRole('checkbox')).toHaveCount(4);
  await expect(inReport(page)).toContainText('UDM does not keep namespaces');
  await expect(inReport(page)).toContainText('types.xsd, line 8');
  await expect(page.getByText('as interfaces of')).toHaveCount(0);
  await expect(go(page)).toBeDisabled();
  await page.getByRole('checkbox', { name: /^I have seen/ }).press('Space');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel('New file').fill('bmdl-draft/orders.udm.json');
  await go(page).press('Enter');
  await expect(page.getByRole('tab', { name: /^orders ?, not saved/ })).toBeVisible();
  await expect(page.locator('footer')).toContainText('0 errors');
});

test('a schema can be compared with its original', async ({ page }) => {
  await start(page);
  await choose(page, 'Choose files', path.join(samples, 'simple.json'));
  await go(page).click();
  await page.getByRole('button', { name: 'Compare with the original' }).click();
  const changes = page.getByRole('region', { name: /^The original compared with/ });
  await expect(changes).toContainText('unchanged');
  await expect(changes.getByRole('group')).toHaveCount(0);
  await expect(go(page)).toHaveCount(0);
  await expect(seen(page)).toHaveCount(0);
  await page.getByRole('tab', { name: /^simple/ }).click();
  await page.getByRole('treeitem', { name: /^Customer/ }).press('ArrowRight');
  await page.getByRole('treeitem', { name: /^email/ }).click();
  await page.getByLabel('Name', { exact: true }).fill('mail');
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Original: simple' }).click();
  await expect(changes).toContainText('Only in the original: 1');
  await expect(changes).toContainText('Only in the schema: 1');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('a large file leaves the window usable and can be stopped', async ({ page }) => {
  await start(page);
  const $defs = Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`Type${i}`, { type: 'object', properties: Object.fromEntries(Array.from({ length: 10 }, (_, k) => [`field${k}`, { type: 'string', description: 'A short description of this field' }])) }]));
  const yaml = `$defs:\n${Object.entries($defs).map(([n, d]) => `  ${n}:\n    type: object\n    properties:\n${Object.keys(d.properties).map(f => `      ${f}:\n        type: string\n        description: A short description of this field`).join('\n')}`).join('\n')}`;
  await choose(page, 'Choose files', { name: 'big.yaml', mimeType: 'text/yaml', buffer: Buffer.from(yaml) });
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('alert')).toContainText('Stopped');
  await expect(page.getByRole('button', { name: 'Other files' })).toBeFocused();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.evaluate(() => { let last = performance.now(); Object.assign(window, { longest: 0 }); const tick = () => { const now = performance.now(); (window as unknown as { longest: number }).longest = Math.max((window as unknown as { longest: number }).longest, now - last); last = now; requestAnimationFrame(tick); }; tick(); });
  await expect(page.getByText('and 3700 more. Use the filter to find them.')).toBeVisible({ timeout: 25_000 });
  expect(await page.evaluate(() => (window as unknown as { longest: number }).longest)).toBeLessThan(1500);
  await go(page).click();
  await expect(page.getByRole('tab', { name: /^big ?, not saved/ })).toBeVisible({ timeout: 10_000 });
});
