import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Saving when something goes wrong: nothing that the architect did is lost without a word.

interface Old { name: string; original: string; schema: { id: string; version: string; source: { main: string; links: string }; definitions: { id: string; name?: string; type: { object?: { elements: { id: string; name: string }[] } } }[] }; links: object }
const old = (JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../samples/old-imports-4.json'), 'utf8')) as Old[]).find(o => o.name === 'small facts, nothing changed')!;
const order = old.schema.definitions.find(d => d.type.object?.elements.some(e => e.name === 'step'))!, step = order.type.object!.elements.find(e => e.name === 'step')!.id, type = { document: old.schema.id, definition: order.id };
const SCHEMA = 'schemas/it.udm.json', MAPPING = 'm/copy.bmdl.json', ORIGINAL = `schemas/${old.schema.source.main}`, LINKS = `schemas/${old.schema.source.links}`;
const mapping = `${JSON.stringify({ bmdlVersion: '0.1', id: 'bmdl_m', version: '0.1', name: 'Copies', mappings: [{ id: 'map_m', name: 'Copy', schemas: [{ document: old.schema.id, version: old.schema.version, path: '../schemas/it.udm.json' }], inputs: [{ name: 'order', type }], output: type, operations: [{ id: 'op_1', map: { source: { from: 'order', path: [step] }, target: [step] } }] }] }, null, 2)}\n`;
type Folder = Record<string, string>;
const problems: string[] = [];
test.use({ viewport: { width: 1500, height: 900 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); });
test.afterEach(() => expect(problems).toEqual([]));

const put = (page: Page, files: Folder) => page.evaluate(async files => {
  for (const [at, text] of Object.entries(files)) {
    const steps = at.split('/'), name = steps.pop()!;
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('safe', { create: true });
    for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: true });
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await out.write(text); await out.close();
  }
}, files);
const read = (page: Page): Promise<Folder> => page.evaluate(async () => {
  const out: Folder = {}, walk = async (dir: FileSystemDirectoryHandle, at: string): Promise<void> => { for await (const [n, h] of dir.entries()) if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`); else out[at + n] = await (await (h as FileSystemFileHandle).getFile()).text(); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('safe'), '');
  return out;
});
const remove = (page: Page, at: string) => page.evaluate(async at => { const steps = at.split('/'), name = steps.pop()!; let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('safe'); for (const s of steps) dir = await dir.getDirectoryHandle(s); await dir.removeEntry(name); }, at);
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }), footer = (page: Page) => page.locator('footer'), front = (page: Page) => page.locator('.document:not(.away)');
async function open(page: Page) { await page.goto('/'); await button(page, 'Open folder').click(); }
async function start(page: Page, more: Folder = {}) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('safe', { create: true }) }));
  await page.goto('/');
  await put(page, { [SCHEMA]: `${JSON.stringify(old.schema, null, 2)}\n`, [LINKS]: `${JSON.stringify(old.links, null, 2)}\n`, [ORIGINAL]: old.original, [MAPPING]: mapping, ...more });
  await button(page, 'Open folder').click();
}
async function rename(page: Page, to: string) {
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: /^It\b/ }).click();
  await front(page).getByRole('treeitem', { name: /^step\b/ }).first().click();
  await page.getByLabel('Name', { exact: true }).fill(to);
  await page.keyboard.press('Enter');
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
}
async function unmap(page: Page) {
  await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
  await page.getByRole('tree', { name: 'Mappings' }).getByRole('treeitem', { name: /^Copy\b/ }).last().click();
  await front(page).locator('[data-column="output"] .cell').getByRole('button').first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove this mapping' }).click();
}
/** Writing this file fails until "heal". */
const breaks = (page: Page, name: string) => page.evaluate(name => {
  const own = FileSystemFileHandle.prototype.createWritable;
  Object.assign(window, { heal: () => { FileSystemFileHandle.prototype.createWritable = own; } });
  FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle) { return this.name === name ? Promise.reject(new Error('The disk is full')) : own.call(this); };
}, name);
const heal = (page: Page) => page.evaluate(() => (window as unknown as { heal: () => void }).heal());

for (const [broken, other] of [['it.udm.json', MAPPING], ['copy.bmdl.json', SCHEMA]]) test(`of two changed files, ${broken} cannot be written: it stays not saved, and is saved later`, async ({ page }) => {
  await start(page);
  const before = await read(page);
  await rename(page, 'pace');
  await unmap(page);
  await breaks(page, broken);
  await button(page, 'Save 2 files').click();
  await expect(page.getByText(/The disk is full/).first()).toBeVisible();
  const half = await read(page), path = Object.keys(before).find(f => f.endsWith(broken))!;
  // The file that failed is what it was, and never half of something.
  expect(half[path]).toBe(before[path]);
  expect(JSON.parse(half[other])).toBeTruthy();
  await expect(button(page, /^Save/).first()).toBeEnabled();
  await heal(page);
  await button(page, /^Save/).first().click();
  await expect(footer(page)).toContainText('Saved');
  const after = await read(page);
  expect(after[SCHEMA]).toContain('"pace"');
  expect(after[MAPPING]).not.toContain('op_1');
  for (const f of [ORIGINAL, LINKS]) expect(after[f]).toBe(before[f]);
});

test('a file that was deleted on the disk while it is changed: the changes are still there, and it is said', async ({ page }) => {
  await start(page);
  await rename(page, 'pace');
  await remove(page, SCHEMA);
  await button(page, 'Save').click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText(`${SCHEMA} is no longer in the folder. It was not saved.`);
  await expect(question.getByRole('button', { name: 'Load it and lose my changes' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(footer(page)).toContainText('Not saved');
  await expect(front(page).getByRole('treeitem', { name: /^pace\b/ }).first()).toBeVisible();
  expect(Object.keys(await read(page))).not.toContain(SCHEMA);
  await button(page, 'Save').click();
  await question.getByRole('button', { name: 'Overwrite it with my version' }).click();
  await expect(footer(page)).toContainText('Saved');
  expect((await read(page))[SCHEMA]).toContain('"pace"');
});

test('two files, and something else changed one of them: only this one is asked about, and Cancel keeps both changes', async ({ page }) => {
  await start(page);
  await rename(page, 'pace');
  await unmap(page);
  const outside = mapping.replace('"Copies"', '"Copies of others"');
  await put(page, { [MAPPING]: outside });
  await button(page, 'Save 2 files').click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('copy.bmdl.json');
  await page.keyboard.press('Escape');
  expect((await read(page))[MAPPING]).toBe(outside);
  await expect(button(page, /^Save/).first()).toBeEnabled();
  await expect(page.getByRole('tab', { name: /^Copy/ })).toContainText('not saved');
  await button(page, /^Save/).first().click();
  await question.getByRole('button', { name: 'Overwrite it with my version' }).click();
  await expect(footer(page)).toContainText('Saved');
  const after = await read(page);
  expect([after[SCHEMA].includes('"pace"'), after[MAPPING].includes('op_1')]).toEqual([true, false]);
});

test('closing the window with changes asks first; a new reading that was cancelled leaves nothing to save', async ({ page }) => {
  await start(page);
  const before = await read(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: /^It\b/ }).click();
  await button(page, 'Read the original again').click();
  await expect(front(page).getByRole('region', { name: 'What would change' })).toBeVisible();
  await front(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(button(page, 'Save')).toBeDisabled();
  const asks = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  expect(await asks()).toBe(false);
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await rename(page, 'pace');
  expect(await asks()).toBe(true);
  expect(await read(page)).toEqual(before);
});

test('old links that nothing uses stay, and are never taken for new ones', async ({ page }) => {
  // Left from an earlier reading, or from somebody else.
  const left = { 'schemas/it-2.source.json': '{"left": "by an earlier reading"}\n', 'schemas/it-3.source.json': 'not even JSON' };
  await start(page, left);
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: /^It\b/ }).click();
  await button(page, 'Read the original again').click();
  await expect(front(page).getByRole('region', { name: 'What would change' })).toBeVisible();
  const boxes = front(page).getByRole('checkbox', { name: /^I have seen/ });
  for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).check();
  await front(page).getByRole('button', { name: 'Apply', exact: true }).click();
  await button(page, 'Save 2 files').click();
  await expect(footer(page)).toContainText('Saved');
  const after = await read(page);
  for (const [f, text] of Object.entries(left)) expect(after[f]).toBe(text);
  expect((JSON.parse(after[SCHEMA]) as Old['schema']).source.links).toBe('it-4.source.json');
  expect(after['schemas/it-4.source.json']).toContain('"reading"');
  await open(page);
  await expect(button(page, 'Save')).toBeDisabled();
  expect(await read(page)).toEqual(after);
});

// A project of every older version of the application, with a schema that has no originals and one that says no version.
test('older projects are opened, looked at and used without "Read the original again", and nothing is written on the way', async ({ page }) => {
  test.setTimeout(60_000);
  const all = ['', '-2', '-3', '-4', '-5'].map(n => (JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../samples/old-imports${n}.json`), 'utf8')) as Old[]).find(o => o.name.endsWith('nothing changed') && o.schema.source.main.endsWith('.json'))!);
  const files = Object.fromEntries(all.flatMap((o, i) => [[`v${i + 1}/it.udm.json`, JSON.stringify({ ...o.schema, id: `udm_v${i + 1}`, name: `Reading ${i + 1}` })], [`v${i + 1}/${o.schema.source.links}`, JSON.stringify({ ...o.links, document: `udm_v${i + 1}` })], [`v${i + 1}/${o.schema.source.main}`, o.original]]));
  await start(page, { ...files, 'plain.udm.json': '{ "id": "udm_plain", "version": "1", "name": "Plain", "definitions": [ {"id": "d", "name": "Thing", "type": {"object": {"elements": []}}} ] }' });
  const before = await read(page);
  await expect(footer(page)).toContainText('Saved');
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  const list = page.getByRole('tree', { name: 'Schemas' });
  await list.getByRole('treeitem', { name: /^Plain\b/ }).click();
  await expect(front(page).getByRole('treeitem', { name: /^Thing\b/ })).toBeVisible();
  for (let i = 1; i <= all.length; i++) {
    await list.getByRole('treeitem', { name: new RegExp(`^Reading ${i}\\b`) }).click();
    await expect(button(page, 'Read the original again')).toBeVisible();
    await button(page, 'Export this schema').click();
    const download = page.waitForEvent('download');
    await front(page).getByRole('button', { name: 'Save a copy' }).click();
    expect(fs.readFileSync(await (await download).path(), 'utf8'), `reading ${i}`).toBe(all[i - 1].original);
  }
  await expect(button(page, 'Save')).toBeDisabled();
  expect(await read(page)).toEqual(before);
  // One change in one of them writes this file, and nothing else. The version of the format and of the links stay.
  await page.getByRole('tab', { name: /^Reading 3/ }).click();
  await front(page).getByRole('treeitem', { level: 2 }).first().click();
  await page.getByLabel('Description', { exact: true }).fill('Looked at');
  await page.keyboard.press('Tab');
  await button(page, 'Save').click();
  await expect(footer(page)).toContainText('Saved');
  const after = await read(page), changed = Object.keys(after).filter(f => after[f] !== before[f]);
  expect([changed, Object.keys(after).sort()]).toEqual([['v3/it.udm.json'], Object.keys(before).sort()]);
  expect((JSON.parse(after['v3/it.udm.json']) as { udmVersion?: string }).udmVersion).toBe((JSON.parse(before['v3/it.udm.json']) as { udmVersion?: string }).udmVersion);
});
