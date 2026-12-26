import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// A project that an older version of the application saved. Its original is read again, in the way of today.

interface Old { name: string; original: string; schema: { source: { main: string; links: string } }; links: object }
const samples = (n: string) => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../samples/old-imports${n}.json`), 'utf8')) as Old[];
const old = samples('-4').find(o => o.name === 'small facts, nothing changed')!;
const ORIGINAL = `schemas/${old.schema.source.main}`;
type Folder = Record<string, string>;
const put = (page: Page, files: Folder) => page.evaluate(async files => {
  for (const [at, text] of Object.entries(files)) {
    const steps = at.split('/'), name = steps.pop()!;
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true });
    for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: true });
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await out.write(text); await out.close();
  }
}, files);
const read = (page: Page): Promise<Folder> => page.evaluate(async () => {
  const out: Folder = {}, walk = async (dir: FileSystemDirectoryHandle, at: string): Promise<void> => { for await (const [n, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`); else out[at + n] = await (await (h as FileSystemFileHandle).getFile()).text(); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('shop'), '');
  return out;
});
async function open(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open folder' }).click();
}
async function start(page: Page, o = old) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }) }));
  await page.goto('/');
  await put(page, { 'schemas/it.udm.json': `${JSON.stringify(o.schema, null, 2)}\n`, [`schemas/${o.schema.source.links}`]: `${JSON.stringify(o.links, null, 2)}\n`, [`schemas/${o.schema.source.main}`]: o.original });
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: /^It\b/ }).click();
}
const form = (page: Page) => page.locator('.document:not(.away)'), about = async (page: Page) => { const b = page.getByRole('button', { name: 'About this schema' }); if (await b.count()) await b.click(); };
const again = (page: Page) => page.getByRole('button', { name: 'Read the original again' }), apply = (page: Page) => form(page).getByRole('button', { name: 'Apply', exact: true });
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
async function confirm(page: Page) { const boxes = form(page).getByRole('checkbox', { name: /^I have seen/ }); for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).check(); }
async function field(page: Page, name: string) { await page.getByRole('treeitem', { name: new RegExp(`^${name}\\b`) }).first().click(); }
async function exported(page: Page) {
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(form(page).getByRole('button', { name: 'Save a copy' })).toBeEnabled();
  const download = page.waitForEvent('download');
  await form(page).getByRole('button', { name: 'Save a copy' }).click();
  return fs.readFileSync(await (await download).path(), 'utf8');
}

test('edit, save, open again, read the original again, undo, redo, save, open again and export', async ({ page }) => {
  await start(page);
  await field(page, 'step');
  await page.getByLabel('Name', { exact: true }).fill('remark');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const before = await read(page);
  await open(page);
  await page.getByRole('tab', { name: /^It\b/ }).click();
  await about(page);
  await again(page).press('Enter');
  const what = form(page).getByRole('region', { name: 'What would change' });
  await expect(what).toContainText('Your changes that stay: 1');
  await expect(what).toContainText('is called remark now');
  await expect(what).toContainText('New reading: limits and formats');
  await accessible(page);
  // Looking at it changes nothing.
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  expect(await read(page)).toEqual(before);
  await again(page).click();
  await expect(what).toBeVisible();
  await confirm(page);
  await apply(page).press('Enter');
  await expect(page.getByRole('tab', { name: /^It\b/ })).toBeFocused();
  await expect(again(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Undo new reading of the original/ }).click();
  await expect(again(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: /^Redo new reading of the original/ }).click();
  await expect(again(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Save 2 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  const after = await read(page);
  // The original and the old links are what they were. The schema leads to the new links.
  expect(Object.keys(after).sort()).toEqual([...Object.keys(before), 'schemas/it-2.source.json'].sort());
  for (const f of [ORIGINAL, 'schemas/it.source.json']) expect(after[f]).toBe(before[f]);
  expect((JSON.parse(after['schemas/it.udm.json']) as Old['schema']).source.links).toBe('it-2.source.json');
  // Undo also works after saving: the old pair is still there.
  await page.getByRole('button', { name: /^Undo new reading/ }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  expect((await read(page))['schemas/it.udm.json']).toBe(before['schemas/it.udm.json']);
  await page.getByRole('button', { name: /^Redo new reading/ }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  expect(await read(page)).toEqual(after);
  await open(page);
  await page.getByRole('tab', { name: /^It\b/ }).click();
  await about(page);
  await expect(form(page)).toContainText('1 change since the import');
  await expect(again(page)).toHaveCount(0);
  expect(await exported(page)).toBe(old.original.replace('"step"', '"remark"'));
});

test('a question has no answer of its own, and nothing can be applied before it is answered', async ({ page }) => {
  await start(page, samples('-4').find(o => o.name === 'more than 0 becomes at least 5'));
  await about(page);
  await again(page).click();
  const asks = form(page).getByRole('region', { name: 'To decide' }), ask = asks.getByRole('group').first();
  await expect(ask).toContainText('Order / price');
  await expect(ask.getByRole('radio', { checked: true })).toHaveCount(0);
  await confirm(page);
  await expect(apply(page)).toBeDisabled();
  await expect(apply(page)).toHaveAccessibleDescription('Answer 1 question first');
  await accessible(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await accessible(page);
  await ask.getByRole('radio', { name: /^Keep what the schema says: minimum 5/ }).press('Space');
  await confirm(page);
  await expect(apply(page)).toBeEnabled();
  await apply(page).click();
  await expect(form(page)).toContainText('1 change since the import');
});

test('links that something else wrote in the meantime are not overwritten, and the schema stays with its own', async ({ page }) => {
  await start(page);
  const before = await read(page);
  await about(page);
  await again(page).click();
  await expect(form(page).getByRole('region', { name: 'What would change' })).toBeVisible();
  await confirm(page);
  await apply(page).click();
  await put(page, { 'schemas/it-2.source.json': '{}' });
  await page.getByRole('button', { name: 'Save 2 files' }).click();
  await expect(page.getByText(/it-2\.source\.json is in the folder already, and it is not overwritten/).first()).toBeVisible();
  expect(await read(page)).toEqual({ ...before, 'schemas/it-2.source.json': '{}' });
});

test('an original that changes while the preview is open is not taken, and one that changed before cannot be read', async ({ page }) => {
  await start(page);
  await about(page);
  await again(page).click();
  await expect(form(page).getByRole('region', { name: 'What would change' })).toBeVisible();
  await confirm(page);
  await put(page, { [ORIGINAL]: `${old.original} ` });
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(form(page)).not.toContainText('What would change');
  await page.getByRole('tab', { name: /^It\b/ }).click();
  await expect(form(page)).toContainText('was changed after the import');
  await expect(again(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Connect with the original' })).toBeVisible();
});

test('saving that ends in the middle leaves a schema with the links that belong to it, and can be done again', async ({ page }) => {
  await start(page);
  const before = await read(page);
  await about(page);
  await again(page).click();
  await expect(form(page).getByRole('region', { name: 'What would change' })).toBeVisible();
  await confirm(page);
  await apply(page).click();
  // The schema is the last file. It cannot be written, as if the computer stopped before it.
  await page.evaluate(() => {
    const own = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, 'createWritable')!.value as (this: FileSystemFileHandle) => Promise<unknown>;
    Object.assign(window, { own });
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle) { return this.name === 'it.udm.json' ? Promise.reject(new Error('The disk is full')) : own.call(this) as ReturnType<FileSystemFileHandle['createWritable']>; };
  });
  await page.getByRole('button', { name: 'Save 2 files' }).click();
  await expect(page.getByText(/The disk is full/).first()).toBeVisible();
  const half = await read(page);
  expect({ ...half, 'schemas/it-2.source.json': '' }).toEqual({ ...before, 'schemas/it-2.source.json': '' });
  expect(half['schemas/it-2.source.json']).toContain('"reading"');
  await page.evaluate(() => { FileSystemFileHandle.prototype.createWritable = (window as unknown as { own: FileSystemFileHandle['createWritable'] }).own; });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  expect((JSON.parse((await read(page))['schemas/it.udm.json']) as Old['schema']).source.links).toBe('it-2.source.json');
});

test('a structure that a mapping uses is asked, the mapping is named, and its file stays as it is', async ({ page }) => {
  const o = samples('-3').find(o => o.name === 'several simple kinds, nothing changed')!, doc = o.schema as unknown as { id: string; version: string; definitions: { id: string; name?: string; type: { object?: { elements: { id: string; name: string; type: object }[] } } }[] };
  const order = doc.definitions.find(d => d.name && d.type.object?.elements.some(e => e.name === 'id'))!, id = order.type.object!.elements.find(e => e.name === 'id')!.id, type = { document: doc.id, definition: order.id };
  const mapping = `${JSON.stringify({ bmdlVersion: '0.1', id: 'bmdl_m', version: '0.1', name: 'Copies', mappings: [{ id: 'map_m', name: 'Copy of the order', schemas: [{ document: doc.id, version: doc.version, path: '../schemas/it.udm.json' }], inputs: [{ name: 'order', type }], output: type, operations: [{ id: 'op_1', map: { source: { from: 'order', path: [id] }, target: [id] } }] }] }, null, 2)}\n`;
  await start(page, o);
  await put(page, { 'm/copy.bmdl.json': mapping });
  await page.getByRole('button', { name: 'Reload' }).click();
  await about(page);
  await again(page).click();
  const ask = form(page).getByRole('region', { name: 'To decide' }).getByRole('group').first();
  await expect(ask).toContainText('Mappings or integrations use it, and its structure would change');
  await expect(ask.getByRole('button', { name: 'Copy of the order' }).first()).toBeVisible();
  await ask.getByRole('radio', { name: /^Take the new reading/ }).check();
  const effects = form(page).getByRole('region', { name: 'Mappings and integrations' });
  await expect(effects).toContainText('No mapping is changed');
  await accessible(page);
  await confirm(page);
  await apply(page).click();
  await page.getByRole('button', { name: 'Save 2 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  expect((await read(page))['m/copy.bmdl.json']).toBe(mapping);
});

test('an original that something else changed since the preview stops "Apply", and nothing changes', async ({ page }) => {
  await start(page);
  await about(page);
  await again(page).click();
  await expect(form(page).getByRole('region', { name: 'What would change' })).toBeVisible();
  await confirm(page);
  await put(page, { [ORIGINAL]: `${old.original} ` });
  await apply(page).click();
  await expect(form(page).getByRole('alert')).toContainText('is not the original any more that was read here. Nothing was changed');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
});

for (const [what, damage] of [['missing', undefined], ['cut off in the middle', (t: string) => t.slice(0, t.length / 2)], ['empty', () => ''], ['not complete', (t: string) => { const c = JSON.parse(t) as { imported: Record<string, { fields?: object }> }; const d = Object.values(c.imported).find(d => d.fields)!; d.fields = Object.fromEntries(Object.entries(d.fields!).slice(1)); return JSON.stringify(c); }]] as [string, ((t: string) => string)?][]) {
  test(`new links that are ${what} when the project is opened again are said, and can be made again`, async ({ page }) => {
    await start(page);
    await page.getByRole('treeitem', { name: /^step\b/ }).first().click();
    await page.getByLabel('Name', { exact: true }).fill('pace');
    await page.keyboard.press('Enter');
    await about(page);
    await again(page).click();
    await expect(form(page).getByRole('region', { name: 'What would change' })).toBeVisible();
    await confirm(page);
    await apply(page).click();
    await page.getByRole('button', { name: 'Save 2 files' }).click();
    await expect(page.locator('footer')).toContainText('Saved');
    const good = await read(page), at = 'schemas/it-2.source.json';
    if (damage) await put(page, { [at]: damage(good[at]) });
    else await page.evaluate(async () => { await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shop')).getDirectoryHandle('schemas')).removeEntry('it-2.source.json'); });
    const damaged = await read(page);
    await open(page);
    await page.getByRole('tab', { name: /^It\b/ }).click();
    await about(page);
    // The export says it in every case, and gives no file.
    await page.getByRole('button', { name: 'Export this schema' }).click();
    await expect(form(page).getByText(/links/).first()).toBeVisible();
    await expect(form(page)).toContainText(/missing, or cannot be read|do not fit the original/);
    await expect(form(page).getByRole('button', { name: 'Save a copy' })).toBeDisabled();
    await accessible(page);
    // Looking has written nothing, and the way back is there.
    expect(await read(page)).toEqual(damaged);
    await form(page).getByRole('button', { name: 'Connect with the original' }).click();
    await expect(form(page).getByRole('region', { name: /^The original compared with/ })).toBeVisible();
    const pace = form(page).getByRole('button', { name: /\/ pace comes from…$/ });
    await pace.click();
    await form(page).getByRole('combobox').last().selectOption({ label: 'Order / step' });
    await confirm(page);
    await form(page).getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('button', { name: /^Save/ }).first().click();
    await expect(page.locator('footer')).toContainText('Saved');
    expect(await exported(page)).toBe(old.original.replace('"step"', '"pace"'));
    expect((await read(page))[ORIGINAL]).toBe(old.original);
  });
}
