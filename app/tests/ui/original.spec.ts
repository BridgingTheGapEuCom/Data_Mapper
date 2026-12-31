import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// A schema and the original that it was made from: what was changed since the import, how the two are connected, and
// the original as it came.

const samples = path.resolve(import.meta.dirname, '../samples'), example = path.resolve(import.meta.dirname, '../../../mapping_rules_format/complex_example');
/** An empty project in the private file system of the browser. */
async function open(page: Page) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
}
const write = (page: Page, at: string, content: number[]) => page.evaluate(async ([at, content]) => {
  const steps = (at as string).split('/'), name = steps.pop()!;
  let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true });
  for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: true });
  const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await out.write(new Uint8Array(content as number[])); await out.close();
}, [at, content] as const);
async function choose(page: Page, button: string, files: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button, exact: true }).click();
  await (await chooser).setFiles(files);
}
const form = (page: Page) => page.locator('.document:not(.away)'), properties = (page: Page) => form(page).getByRole('group', { name: /^Properties of/ });
const save = (page: Page) => form(page).getByRole('button', { name: 'Save a copy' });
async function simple(page: Page, files: Parameters<typeof choose>[2] = path.join(samples, 'simple.json'), confirm = false) {
  await open(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, 'Choose files', files);
  if (confirm) await form(page).getByRole('checkbox', { name: /^I have seen/ }).check();
  await form(page).getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Save 3 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
}
async function rename(page: Page, from: string, to: string) {
  await page.getByRole('treeitem', { name: new RegExp(`^${from}\\b`) }).first().click();
  await page.getByLabel('Name', { exact: true }).fill(to);
  await page.keyboard.press('Enter');
}
const about = (page: Page) => page.getByRole('button', { name: 'About this schema' }).click();
/** Undo and redo belong to the schema. The report is looked at again after each. */
async function step(page: Page, tab: RegExp, what: 'Undo' | 'Redo') { await page.getByRole('tab', { name: tab }).first().click(); await page.getByRole('button', { name: new RegExp(`^${what} decision about`) }).press('Enter'); await page.getByRole('tab', { name: /^Export/ }).click(); }
async function saved(page: Page) { const download = page.waitForEvent('download'); await save(page).click(); const file = await download; return { name: file.suggestedFilename(), bytes: fs.readFileSync(await file.path()), at: await file.path() }; }

test('the changes since the import are listed, lead to their field, and go away when they are taken back', async ({ page }) => {
  await simple(page);
  await expect(properties(page)).toContainText('No changes since the import');
  await expect(page.getByRole('button', { name: 'Connect with the original' })).toHaveCount(0);
  await page.getByRole('treeitem', { name: /^Customer/ }).press('ArrowRight');
  await rename(page, 'email', 'mail');
  await about(page);
  const since = properties(page).locator('.since');
  await since.getByText('1 change since the import').press('Enter');
  await expect(since).toContainText('Customer / email: is called mail now');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await since.getByRole('button', { name: 'Customer / email' }).press('Enter');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('mail');
  await page.getByRole('button', { name: /^Undo/ }).click();
  await about(page);
  await expect(properties(page)).toContainText('No changes since the import');
});

test('an original comes back byte for byte, in any encoding, also after it was read from the folder again', async ({ page }) => {
  const text = '\uFEFF{\r\n\t"$schema": "https://json-schema.org/draft/2020-12/schema",\r\n  "type":"object",  "properties": { "ząb": {"type":"string", "x-own": 1.50} }\r\n}', utf16 = Buffer.from(text, 'utf16le');
  await simple(page, { name: 'a.json', mimeType: 'application/json', buffer: utf16 });
  for (const again of [false, true]) {
    if (again) { await page.getByRole('button', { name: 'Reload' }).click(); await page.getByRole('tab', { name: /^a$/ }).click(); }
    await page.getByRole('button', { name: 'Export this schema' }).click();
    await expect(page.getByRole('radio', { name: 'Updated original: JSON Schema, 1 file' })).toBeChecked();
    await expect(page.getByRole('region', { name: 'Exported schema' })).toContainText('"x-own": 1.50');
    const file = await saved(page);
    expect([file.name, file.bytes.equals(utf16)]).toEqual(['a.json', true]);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('a change in an OpenAPI file has to be confirmed after its operations were shown, with the keyboard only', async ({ page }) => {
  const api = path.resolve(import.meta.dirname, '../fixtures/openapi-2.0/petstore-expanded.yaml');
  await simple(page, api);
  await page.getByRole('treeitem', { name: /^Error\b/ }).first().press('ArrowRight');
  await rename(page, 'message', 'words');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(page.getByRole('radio', { name: /^Updated original: OpenAPI/ })).toBeChecked();
  const report = page.getByRole('region', { name: 'Report' }), look = report.getByRole('button', { name: 'Look at the operations and confirm…' }), would = report.getByRole('region', { name: 'What this means: change of the API' }), apply = would.getByRole('button', { name: 'Apply' }), box = would.getByRole('checkbox', { name: 'I have seen that this changes the API for 4 operations' });
  await expect(report).toContainText('4 operations of the API use it');
  await expect(report).toContainText('No file is made before each change of the API is confirmed.');
  await expect(save(page)).toBeDisabled();
  await look.press('Enter');
  await expect(would.getByRole('heading', { name: 'Operations of the API that use it: 4' })).toBeVisible();
  await expect(would.getByRole('list', { name: 'In responses: 4' }).getByRole('listitem')).toHaveCount(4);
  await expect(would).toContainText(/GET \/pets, response default, line \d+/);
  await expect(would).toContainText('whether they still work with the API is not known');
  await expect(would).toContainText('In a response: Who reads it may not find it under the old name.');
  await expect(would).not.toContainText(/In a request:|compatible|safe/);
  await expect(box).not.toBeChecked();
  await expect(apply).toBeDisabled();
  await expect(would).toContainText('Confirm the change of the API first');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await box.press('Space');
  await apply.press('Enter');
  await expect(save(page)).toBeEnabled();
  await expect(report).toContainText('Used by 4 operations of the API');
  await report.getByText('Used by 4 operations of the API').click();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const before = fs.readFileSync(api, 'utf8').split('\n'), after = (await saved(page)).bytes.toString('utf8').split('\n');
  expect(after.flatMap((l, n) => l === before[n] ? [] : [l.trim()])).toEqual(['- words', 'words:']);
});

const typed = () => { const own = { type: 'object', properties: { id: { type: 'string' }, note: { type: 'string' } } }, body = (types: string[]) => ({ description: 'x', content: Object.fromEntries(types.map(t => [t, { schema: own }])) }); return JSON.stringify({ openapi: '3.0.3', info: { title: 'T', version: '1' }, paths: { '/orders': { get: { responses: { 200: body(['application/json', 'application/xml', 'text/plain']), 404: body(['application/json']) } } } } }, null, 1); };
test('a content that is there for several types: each one is decided with the keyboard, and the decision is still there after opening again', async ({ page }) => {
  const before = typed();
  await simple(page, { name: 'typed.json', mimeType: 'application/json', buffer: Buffer.from(before) });
  await page.getByRole('treeitem', { name: /^GET \/orders 200 response\b/ }).first().press('ArrowRight');
  await rename(page, 'id', 'key');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  const report = page.getByRole('region', { name: 'Report' }), would = report.getByRole('region', { name: 'What this means: change of the API' }), apply = would.getByRole('button', { name: 'Apply' }), xml = would.getByRole('group', { name: 'application/xml' }), plain = would.getByRole('group', { name: 'text/plain' });
  await report.getByRole('button', { name: 'Choose the types of the content and confirm…' }).press('Enter');
  await expect(would.getByRole('heading', { name: 'Types of this content in the original: 3' })).toBeVisible();
  await expect(would).toContainText(/This schema shows application\/json \(.*, line \d+\), so this one always changes/);
  await expect(xml).toContainText(/line \d+: GET \/orders, response 200/);
  // Nothing is chosen by the application.
  for (const g of [xml, plain]) for (const n of ['Changes too', 'Stays as it is']) await expect(g.getByRole('radio', { name: n })).not.toBeChecked();
  await expect(would).toContainText('Decide about each type of the content first');
  await expect(apply).toBeDisabled();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await xml.getByRole('radio', { name: 'Changes too' }).press('Space');
  await expect(apply).toBeDisabled();
  await plain.getByRole('radio', { name: 'Changes too' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(plain.getByRole('radio', { name: 'Stays as it is' })).toBeChecked();
  // What was confirmed is exactly this choice.
  const box = would.getByRole('checkbox', { name: 'I have seen that this changes the API for 1 operation, for application/json, application/xml' });
  await expect(box).toBeVisible();
  await expect(would.getByRole('list', { name: 'In responses: 2' }).getByRole('listitem')).toHaveCount(2);
  await expect(box).toBeEnabled();
  await box.press('Space');
  await expect(box).toBeChecked();
  await expect(apply).toBeEnabled();
  // Another choice, and it has to be confirmed again.
  await xml.getByRole('radio', { name: 'Changes too' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(would.getByRole('checkbox', { name: 'I have seen that this changes the API for 1 operation, for application/json', exact: true })).not.toBeChecked();
  await expect(apply).toBeDisabled();
  await page.keyboard.press('ArrowUp');
  await expect(box).not.toBeChecked();
  await expect(box).toBeEnabled();
  await box.press('Space');
  await expect(box).toBeChecked();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await apply.press('Enter');
  await expect(save(page)).toBeEnabled();
  const kinds = (t: string) => { const c = JSON.parse(t).paths['/orders'].get.responses; return [...Object.values<{ schema: { properties: object } }>(c[200].content), c[404].content['application/json']].map(x => Object.keys(x.schema.properties)[0]); };
  expect(kinds((await saved(page)).bytes.toString('utf8'))).toEqual(['key', 'key', 'id', 'id']);
  await expect(report).toContainText('Change application/xml too');
  await expect(report).toContainText('Leave text/plain as it is');
  // The choice for each type is taken back, and done again.
  await step(page, /^typed\b/, 'Undo');
  await expect(save(page)).toBeDisabled();
  await expect(report).not.toContainText('Leave text/plain as it is');
  await step(page, /^typed\b/, 'Redo');
  await expect(save(page)).toBeEnabled();
  expect(kinds((await saved(page)).bytes.toString('utf8'))).toEqual(['key', 'key', 'id', 'id']);
  await page.getByRole('button', { name: /^Save \d files$/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  await page.reload();
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('tab', { name: /^typed\b/ }).first().click();
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(save(page)).toBeEnabled();
  expect(kinds((await saved(page)).bytes.toString('utf8'))).toEqual(['key', 'key', 'id', 'id']);
});

test('a shared parameter: all of its operations are shown and confirmed with the keyboard, and the decision goes with undo and comes back with redo', async ({ page }) => {
  const before = `swagger: '2.0'
info: { title: T, version: '1' }
parameters:
  Limit: # for every list
    name: limit
    in: query
    type: integer
    maximum: 100
paths:
  /orders:
    get:
      operationId: orders
      parameters: [{ $ref: '#/parameters/Limit' }]
      responses: { '200': { description: x } }
  /lines:
    get:
      operationId: lines
      parameters: [{ $ref: '#/parameters/Limit' }]
      responses: { '200': { description: x } }
`;
  await simple(page, { name: 'lists.yaml', mimeType: 'application/yaml', buffer: Buffer.from(before) });
  await page.getByRole('treeitem', { name: /^orders query\b/ }).first().press('ArrowRight');
  await rename(page, 'limit', 'most');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  const report = page.getByRole('region', { name: 'Report' }), would = report.getByRole('region', { name: /^What this means/ }), apply = would.getByRole('button', { name: 'Apply' }), box = would.getByRole('checkbox', { name: /^I have seen that this changes the API for 2 operations/ });
  await expect(save(page)).toBeDisabled();
  await report.getByRole('button', { name: /^(Look at the operations|Change .* for everything)/ }).first().press('Enter');
  await expect(would.getByRole('list', { name: 'In requests: 2' }).getByRole('listitem')).toHaveCount(2);
  await expect(would).toContainText(/GET \/orders, query parameter limit, over "Limit", line \d+/);
  await expect(would).toContainText(/GET \/lines, query parameter limit, over "Limit", line \d+/);
  await expect(would).toContainText('It belongs to the shared part "Limit"');
  await expect(would).toContainText('Calls with the old name can fail');
  await expect(would).not.toContainText(/compatible|safe/);
  await expect(apply).toBeDisabled();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  for (const c of await would.getByRole('checkbox').all()) { await expect(c).toBeEnabled(); await c.press('Space'); }
  await expect(box).toBeChecked();
  await apply.press('Enter');
  await expect(save(page)).toBeEnabled();
  const want = before.replace('name: limit', 'name: most');
  expect((await saved(page)).bytes.toString('utf8')).toBe(want);
  await step(page, /^lists\b/, 'Undo');
  await expect(save(page)).toBeDisabled();
  await step(page, /^lists\b/, 'Redo');
  await expect(save(page)).toBeEnabled();
  expect((await saved(page)).bytes.toString('utf8')).toBe(want);
});

test('a change in an API that is never written is refused with the line, and without it the file comes back byte for byte', async ({ page }) => {
  const api = path.resolve(import.meta.dirname, '../fixtures/openapi-2.0/petstore-expanded.yaml');
  await simple(page, api);
  await page.getByRole('treeitem', { name: /^find pet by id path\b/ }).first().press('ArrowRight');
  await rename(page, 'id', 'number');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  const report = page.getByRole('region', { name: 'Report' });
  await expect(report).toContainText('Not possible');
  await expect(report).toContainText(/line \d+/);
  await expect(save(page)).toBeDisabled();
  await expect(page.getByRole('region', { name: 'Exported schema' })).toHaveCount(0);
  await page.getByRole('tab', { name: /petstore/ }).first().click();
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.getByRole('tab', { name: /^Export/ }).click();
  await expect(report).toContainText('byte for byte');
  expect((await saved(page)).bytes.equals(fs.readFileSync(api))).toBe(true);
});

test('a schema that very many operations use: all of them are there, and the list does not fill the page', async ({ page }) => {
  const answer = { description: 'x', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  const paths = Object.fromEntries(Array.from({ length: 400 }, (_, n) => [`/a${n}`, { get: { responses: { default: answer } } }]));
  await simple(page, { name: 'big.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ openapi: '3.0.3', info: { title: 'T', version: '1' }, paths, components: { schemas: { Error: { type: 'object', properties: { message: { type: 'string' } } } } } }, null, 1)) });
  await page.getByRole('treeitem', { name: /^Error\b/ }).first().press('ArrowRight');
  await rename(page, 'message', 'words');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await page.getByRole('button', { name: 'Look at the operations and confirm…' }).click();
  const list = page.getByRole('list', { name: 'In responses: 400' });
  await expect(list.getByRole('listitem')).toHaveCount(400);
  expect((await list.boundingBox())!.height).toBeLessThan(260);
  await expect(page.getByRole('checkbox', { name: 'I have seen that this changes the API for 400 operations' })).toBeVisible();
});

test('several files come back as one archive with their folders', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, 'Choose a folder', path.join(samples, 'orders-xsd'));
  await page.getByLabel('Main file').selectOption('orders.xsd');
  await form(page).getByRole('checkbox', { name: /^I have seen/ }).check();
  await form(page).getByRole('button', { name: 'Import', exact: true }).click();
  // Before it is saved, too.
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await page.getByLabel('Show', { exact: true }).selectOption('common/types.xsd');
  await expect(page.getByRole('region', { name: 'Exported schema' })).toContainText('schema');
  const file = await saved(page);
  expect(file.name).toBe('orders-0.1.zip');
  const got = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({n:z.read(n).hex() for n in z.namelist()}))', file.at], { encoding: 'utf8' })) as Record<string, string>;
  expect(got).toEqual(Object.fromEntries(['orders.xsd', 'lines.xsd', 'common/types.xsd'].map(f => [f, fs.readFileSync(path.join(samples, 'orders-xsd', f)).toString('hex')])));
});

/** All changes that need it are confirmed, with the keyboard only. */
async function confirmAll(page: Page) {
  const report = page.getByRole('region', { name: 'Report' }), look = report.getByRole('button', { name: /^(Look at the operations and confirm|Change .*for all uses)…$/ });
  await look.first().press('Enter');
  const would = report.getByRole('region', { name: /^What this means: change/ });
  for (const box of await would.getByRole('checkbox').all()) await box.press('Space');
  await would.getByRole('button', { name: 'Apply' }).press('Enter');
  await expect(would).toHaveCount(0);
}
const unpacked = (at: string) => JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({n:z.read(n).decode() for n in z.namelist()}))', at], { encoding: 'utf8' })) as Record<string, string>;
async function shop(page: Page) {
  await open(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, 'Choose a folder', path.join(samples, 'shop'));
  await page.getByLabel('Main file').selectOption('shop.yaml');
  await form(page).getByRole('checkbox', { name: /^I have seen/ }).check();
  await form(page).getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /^Save \d+ files$/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  await page.getByRole('treeitem', { name: /^Problem\b/ }).first().press('ArrowRight');
  await rename(page, 'title', 'heading');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
}
const SHOP = ['shop.yaml', 'common/problem.yaml'], before = () => Object.fromEntries(SHOP.map(f => [f, fs.readFileSync(path.join(samples, 'shop', f), 'utf8')]));

test('a change in another file of an API: every file says what is written in it, and the others stay as they are', async ({ page }) => {
  await shop(page);
  await expect(save(page)).toBeDisabled();
  await confirmAll(page);
  await expect(save(page)).toBeEnabled();
  const files = page.getByRole('region', { name: 'Files' });
  await expect(files).toContainText('Files: 1 changed, and 1 stays as it is, byte for byte.');
  await expect(files.getByRole('list', { name: 'Places in common/problem.yaml' })).toContainText(/Problem: changed, line \d+/);
  await files.getByText(/operations? of the API affected/).click();
  await expect(files).toContainText('GET /orders');
  await expect(files).toContainText('No mapping or integration of this project uses these parts.');
  await expect(page.getByRole('region', { name: 'What changed' })).toContainText('common/problem.yaml, line');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const got = unpacked((await saved(page)).at), was = before();
  expect(Object.keys(got).sort()).toEqual([...SHOP].sort());
  expect([got['shop.yaml'], got['common/problem.yaml']]).toEqual([was['shop.yaml'], was['common/problem.yaml'].replaceAll('title', 'heading')]);
  await files.getByRole('button', { name: /^line \d+$/ }).first().press('Enter');
  await expect(page.getByRole('tab', { selected: true })).toContainText('problem.yaml');
});

test('two schemas that want the same place of one original in different ways: no file is made', async ({ page }) => {
  await shop(page);
  await confirmAll(page);
  await page.getByRole('button', { name: /^Save/ }).filter({ hasNotText: 'copy' }).first().click();
  await expect(page.locator('footer')).toContainText('Saved');
  // The same again under another name, with another wish.
  await page.evaluate(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shop')).getDirectoryHandle('schemas'), all: [string, string][] = [];
    for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'file') all.push([name, await (await (h as FileSystemFileHandle).getFile()).text()]);
    const [name, text] = all.find(([n]) => n.endsWith('.udm.json'))!, doc = JSON.parse(text) as { id: string; name: string; source: { links: string } }, links = all.find(([n]) => n === doc.source.links)!;
    const swap = (s: string) => s.replaceAll(doc.id, `${doc.id}_two`).replaceAll('"heading"', '"caption"').replaceAll(doc.source.links, `two-${links[0]}`).replace(`"name": "${doc.name}"`, '"name": "Second shop"');
    for (const [n, t] of [[`two-${name}`, swap(text)], [`two-${links[0]}`, swap(links[1])]]) { const w = await (await dir.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); }
  });
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.getByRole('tab', { name: /^Export/ }).click();
  const others = page.getByRole('region', { name: 'Other schemas from the same original' });
  await expect(others).toContainText('Second shop comes from 2 of the same files too. Both cannot count:');
  await expect(others.getByRole('list', { name: 'Conflicts with Second shop' })).toContainText(/common\/problem\.yaml, line \d+: "Second shop" changes the same part of this file/);
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('No file is made while another schema wants to change the same place');
  await expect(page.getByRole('region', { name: 'Files' })).toContainText('What would be written: 1 changed');
  await expect(page.getByRole('region', { name: 'What would change' })).toContainText('heading: { type: string }');
  await expect(save(page)).toBeDisabled();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // With a newer copy of the original behind the second one, the two are not the same file any more. This is said.
  await page.evaluate(async () => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('shop')).getDirectoryHandle('schemas'), put = async (d: FileSystemDirectoryHandle, n: string, t: string) => { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); }, text = async (d: FileSystemDirectoryHandle, n: string) => (await (await d.getFileHandle(n)).getFile()).text();
    const doc = JSON.parse(await text(dir, 'two-shop.udm.json')) as { source: { main: string; others: string[] } }, walk = async (p: string, make: boolean) => { let d = dir; const way = p.split('/'), name = way.pop()!; for (const s of way) d = await d.getDirectoryHandle(s, { create: make }); return [d, name] as const; };
    for (const p of [doc.source.main, ...doc.source.others]) { const [d, n] = await walk(p, false), [e, m] = await walk(`newer/${p}`, true); await put(e, m, `# newer\n${await text(d, n)}`); }
    await put(dir, 'two-shop.udm.json', JSON.stringify({ ...doc, source: { ...doc.source, main: `newer/${doc.source.main}`, others: doc.source.others.map(o => `newer/${o}`) } }));
  });
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.getByRole('tab', { name: /^Export/ }).click();
  await expect(others).toContainText('Second shop has files with the same name and another content: shop.yaml, common/problem.yaml. This could be another version of the same original.');
  await expect(save(page)).toBeEnabled();
});

test('a change is written into the original, and only there', async ({ page }) => {
  await simple(page);
  await page.getByRole('treeitem', { name: /^Customer/ }).press('ArrowRight');
  await page.getByRole('treeitem', { name: /^email/ }).click();
  await page.getByLabel('Sensitive').selectOption('Yes');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  // A mark that only UDM has does not concern the original.
  await expect(form(page).getByRole('region', { name: 'Report' })).toContainText('1 change is only in UDM');
  await expect(save(page)).toBeEnabled();
  await page.getByRole('tab', { name: /^simple/ }).click();
  await rename(page, 'email', 'mail');
  await page.getByRole('tab', { name: 'Export: simple' }).click();
  const report = form(page).getByRole('region', { name: 'Report' }), changed = page.getByRole('region', { name: 'What changed' });
  await expect(page.getByRole('radio', { name: 'Updated original: JSON Schema, 1 file, 1 changed' })).toBeChecked();
  await expect(report).toContainText('1 change since the import · 1 updated');
  await expect(report).toContainText('Customer / email: is called mail now');
  await expect(changed).toContainText('"mail": { "type": "string" }');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const file = await saved(page);
  expect([file.name, file.bytes.toString()]).toEqual(['simple.json', fs.readFileSync(path.join(samples, 'simple.json'), 'utf8').replace('"email"', '"mail"')]);
  await page.getByLabel('Show', { exact: true }).selectOption('simple.json (changed)');
  await expect(page.getByRole('region', { name: 'Exported schema' })).toContainText('"mail"');
  // Nothing was changed in the project itself: the original is still what it was.
  await page.getByRole('tab', { name: /^simple/ }).click();
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.getByRole('tab', { name: 'Export: simple' }).click();
  await expect(report).toContainText('Nothing is changed');
  await page.getByRole('tab', { name: /^simple/ }).click();
  await rename(page, 'email', 'mail');
  await page.getByRole('tab', { name: 'Export: simple' }).click();
  await page.getByRole('radio', { name: 'Another format' }).check();
  await expect(page.getByRole('region', { name: 'Exported schema' })).toContainText('"mail"');
});

test('a change that a rule of the original stands against is refused with the reason and the line, and nothing else takes its place', async ({ page }) => {
  await simple(page, { name: 'simple.json', mimeType: 'application/json', buffer: Buffer.from('{\n  "$schema": "https://json-schema.org/draft/2020-12/schema",\n  "type": "object",\n  "properties": { "a": { "type": "string" }, "b": { "type": "string" } },\n  "patternProperties": { "^x-": { "type": "integer" } }\n}') });
  await page.getByRole('treeitem', { name: /^simple/ }).last().press('ArrowRight');
  await rename(page, 'b', 'c');
  await rename(page, 'a', 'x-a');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  const report = form(page).getByRole('region', { name: 'Report' });
  await expect(report).toContainText('2 changes since the import · 1 conflict · 1 no problem');
  await expect(report).toContainText('The original has rules for all names that fit "^x-" (simple.json, line 1)');
  await expect(save(page)).toBeDisabled();
  await expect(save(page)).toHaveAccessibleDescription('It cannot be exported: see the report');
  await expect(page.getByRole('radio', { name: /^Updated original/ })).toBeChecked();
  await expect(page.getByRole('region', { name: /^(Exported schema|What changed)$/ })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // With the keyboard to the field, and back with undo.
  await report.getByRole('button', { name: /\/ a$/ }).press('Enter');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('x-a');
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.getByRole('tab', { name: 'Export: simple' }).click();
  await expect(save(page)).toBeEnabled();
  const got = page.getByRole('region', { name: 'What changed' });
  await got.focus();
  await expect(got).toBeFocused();
  await expect(got).toContainText('"c": { "type": "string" }');
});

test('an original that was changed in the folder is not used, and the reason is said', async ({ page }) => {
  await simple(page);
  await write(page, 'schemas/originals/simple-0.1/simple.json', [...fs.readFileSync(path.join(samples, 'simple.json')), 32]);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(properties(page)).toContainText('was changed after the import');
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(save(page)).toBeDisabled();
  await expect(form(page)).toContainText('was changed after the import');
  // The changed file can become the original again, when the architect says so.
  await form(page).getByRole('button', { name: 'Connect with the original' }).click();
  await form(page).getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('tab', { name: /^simple/ })).toBeFocused();
  await expect(properties(page)).toContainText('No changes since the import');
  await page.getByRole('button', { name: 'Save 2 files' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
});

test('a schema from before is connected with its original, what is not certain is asked, and undo takes it back', async ({ page }) => {
  await open(page);
  const doc = JSON.parse(fs.readFileSync(path.join(example, 'order-batch.udm.json'), 'utf8')) as { definitions: { type: { object?: { elements: { name: string }[] } } }[] }, field = doc.definitions.flatMap(d => d.type.object?.elements ?? []).find(e => e.name === 'loyaltyTier') ?? doc.definitions.flatMap(d => d.type.object?.elements ?? [])[0], was = field.name;
  field.name = 'other';
  const text = JSON.stringify(doc, null, 2);
  await write(page, 'batch.udm.json', [...Buffer.from(text)]);
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.getByRole('treeitem', { name: /^ERP Global Order Batch/ }).first().click();
  await page.getByRole('button', { name: 'Connect with the original' }).click();
  await choose(page, 'Choose files', path.join(example, 'source.xsd'));
  const changes = form(page).getByRole('region', { name: /^The original compared with/ }), connect = form(page).getByRole('button', { name: 'Connect', exact: true });
  await expect(changes).toContainText('Only in the schema');
  await expect(connect).toBeDisabled();
  await expect(form(page)).toContainText('Confirm what is not connected first');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await changes.getByRole('button', { name: /\/ other comes from…$/ }).press('Enter');
  const from = changes.getByRole('combobox');
  await expect(from.or(changes.getByRole('searchbox')).first()).toBeFocused();
  await from.selectOption({ index: await from.locator('option').evaluateAll((all, was) => all.findIndex(o => o.textContent?.endsWith(`/ ${was}`)), was) });
  await expect(changes).toContainText('Decided: 1');
  await expect(changes).toContainText('is called other now');
  await expect(changes).toContainText('was positiveInteger, is PositiveInteger');
  const sure = form(page).getByRole('checkbox', { name: /^I have seen the/ });
  if (await sure.count()) await sure.press('Space');
  await connect.press('Enter');
  await expect(page.getByRole('button', { name: 'Save 3 files' })).toBeEnabled();
  await properties(page).getByText(/changes? since the import/).first().click();
  await expect(properties(page)).toContainText('is called other now');
  await page.getByRole('button', { name: /^Undo connection with the original/ }).click();
  await expect(page.getByRole('button', { name: 'Connect with the original' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
});

const PRICE = '{\n  "$schema": "https://json-schema.org/draft/2020-12/schema",\n  "title": "Order",\n  "type": "object",\n  "properties": {\n    "price": { "type": "number", "multipleOf": 0.05, "x-unit": "EUR" },\n    "note": { "type": "string" }\n  }\n}';
async function toText(page: Page) {
  await page.getByRole('treeitem', { name: /^Order/ }).last().press('ArrowRight');
  await page.getByRole('treeitem', { name: /^price/ }).click();
  await page.getByLabel('Type', { exact: true }).selectOption({ label: 'string' });
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
}
test('a conflict is decided with its consequences in view, saved, still there after opening it again, and taken back', async ({ page }) => {
  await simple(page, { name: 'order.json', mimeType: 'application/json', buffer: Buffer.from(PRICE) }, true);
  await toText(page);
  const report = form(page).getByRole('region', { name: 'Report' }), what = report.getByRole('group', { name: /^What can be done about/ }), take = what.getByRole('button', { name: 'Take "multipleOf" out of the original…' });
  await expect(save(page)).toBeDisabled();
  await expect(what.getByRole('button')).toHaveText(['Take "multipleOf" out of the original…', 'Undo this change…']);
  // Everything with the keyboard. Looking at it decides nothing.
  await take.press('Enter');
  await expect(take).toHaveAttribute('aria-expanded', 'true');
  const would = report.getByRole('region', { name: /^What this means/ });
  await expect(would).toContainText('"multipleOf": 0.05 is taken out of the original');
  await expect(would).toContainText('order.json, line 6');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await would.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(would).toHaveCount(0);
  await expect(save(page)).toBeDisabled();
  await take.press('Enter');
  await would.getByRole('button', { name: 'Apply' }).press('Enter');
  await expect(save(page)).toBeEnabled();
  await expect(report).toContainText('1 decision about the original');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect((await saved(page)).bytes.toString()).toBe(PRICE.replace('"number", "multipleOf": 0.05', '"string"'));
  // Saved, and read again from the folder.
  await page.getByRole('button', { name: /^Save \d files$/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  await page.reload();
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('tab', { name: /^order\b/ }).first().click();
  await expect(properties(page)).toContainText('Order / price: Take "multipleOf" out of the original');
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(save(page)).toBeEnabled();
  await report.getByRole('button', { name: 'Take back the decision about Order / price' }).press('Enter');
  await expect(save(page)).toBeDisabled();
  await expect(report).toContainText('1 conflict');
  await page.getByRole('tab', { name: /^order\b/ }).first().click();
  await page.getByRole('button', { name: /^Undo decision about Order \/ price/ }).click();
  await expect(properties(page)).toContainText('1 decision about the original');
});
test('a change that stands against a rule is taken back from the report, and the others stay', async ({ page }) => {
  await simple(page, { name: 'order.json', mimeType: 'application/json', buffer: Buffer.from(PRICE) }, true);
  await toText(page);
  await page.getByRole('tab', { name: /^order\b/ }).first().click();
  await rename(page, 'note', 'remark');
  await page.getByRole('tab', { name: 'Export: order' }).click();
  const report = form(page).getByRole('region', { name: 'Report' });
  await report.getByRole('button', { name: 'Undo this change…' }).click();
  await report.getByRole('button', { name: 'Apply' }).click();
  await expect(save(page)).toBeEnabled();
  await expect(report).toContainText('1 change since the import · 1 updated');
  expect((await saved(page)).bytes.toString()).toBe(PRICE.replace('"note"', '"remark"'));
});
test('a YAML original keeps its comments, and a change that somebody made outside of the application is found', async ({ page }) => {
  const yaml = '# our order\n$schema: https://json-schema.org/draft/2020-12/schema\ntitle: Order\ntype: object\nproperties:\n  note: {type: string}   # free text\n  other: &o\n    type: string\n  same: *o\n';
  await simple(page, { name: 'order.yaml', mimeType: 'text/yaml', buffer: Buffer.from(yaml) });
  const [at, text] = await page.evaluate(async () => {
    const find = async (dir: FileSystemDirectoryHandle, way: string): Promise<[string, string] | undefined> => { for await (const [n, h] of (dir as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) { if (h.kind === 'directory') { const x = await find(h as FileSystemDirectoryHandle, `${way}${n}/`); if (x) return x; } else if (n.endsWith('.udm.json')) return [way + n, await (await (h as FileSystemFileHandle).getFile()).text()]; } return undefined; };
    return (await find(await (await navigator.storage.getDirectory()).getDirectoryHandle('shop'), ''))!;
  });
  await write(page, at, [...Buffer.from(text.replace('"name": "note"', '"name": "remark"'))]);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(properties(page)).toContainText('1 change since the import');
  await page.getByRole('button', { name: 'Export this schema' }).click();
  await expect(save(page)).toBeEnabled();
  expect((await saved(page)).bytes.toString()).toBe(yaml.replace('note:', 'remark:'));
});

const KEYED = '<?xml version="1.0" encoding="ISO-8859-1"?>\r\n<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:o="urn:o" targetNamespace="urn:o" elementFormDefault="qualified">\r\n  <!-- Größe -->\r\n  <xs:element name="orders">\r\n    <xs:complexType>\r\n      <xs:sequence>\r\n        <xs:element name="order" maxOccurs="unbounded">\r\n          <xs:complexType>\r\n            <xs:sequence>\r\n              <xs:element name="note" type="xs:string"/>\r\n              <xs:element name="remark" type="xs:string"/>\r\n            </xs:sequence>\r\n            <xs:attribute name="nr" type="xs:string" use="required"/>\r\n          </xs:complexType>\r\n        </xs:element>\r\n      </xs:sequence>\r\n    </xs:complexType>\r\n    <xs:key name="byNumber">\r\n      <xs:selector xpath="o:order"/>\r\n      <xs:field xpath="@nr"/>\r\n    </xs:key>\r\n  </xs:element>\r\n</xs:schema>\r\n', latin = (s: string) => Buffer.from(s, 'latin1');
/** Opens the fields of an order with the keyboard. */
async function toFields(page: Page) { await page.getByRole('treeitem', { name: /^orders\b/ }).last().press('ArrowRight'); await page.getByRole('treeitem', { name: /^order\b(?!s)/ }).first().press('ArrowRight'); }
test('an XSD: a new name goes into the field and the path of its key, with the keyboard, and undo, redo and opening again keep it right', async ({ page }) => {
  await simple(page, { name: 'keyed.xsd', mimeType: 'application/xml', buffer: latin(KEYED) }, true);
  await toFields(page);
  await rename(page, 'nr', 'number');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).press('Enter');
  const report = form(page).getByRole('region', { name: 'Report' }), changed = page.getByRole('region', { name: 'What changed' });
  await expect(page.getByRole('radio', { name: 'Updated original: XSD, 1 file, 1 changed' })).toBeChecked();
  await expect(report).toContainText('1 change since the import · 1 updated');
  await expect(report).toContainText('Messages with the name "nr" do not fit any more');
  await expect(report).toContainText('The new name is written into the paths of the rule "byNumber" (key, line 18) too');
  await expect(report).not.toContainText(/\bAPI\b|operation|compatible/);
  await expect(changed).toContainText('<xs:field xpath="@number"/>');
  for (const colorScheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme }); expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]); }
  const want = latin(KEYED.replace('name="nr"', 'name="number"').replace('"@nr"', '"@number"')), first = await saved(page);
  expect([first.name, first.bytes.equals(want)]).toEqual(['keyed.xsd', true]);
  await page.getByRole('tab', { name: /^keyed/ }).first().click();
  await page.getByRole('button', { name: /^Undo/ }).press('Enter');
  await page.getByRole('tab', { name: 'Export: keyed' }).click();
  await expect(report).toContainText('Nothing is changed');
  expect((await saved(page)).bytes.equals(latin(KEYED))).toBe(true);
  await page.getByRole('tab', { name: /^keyed/ }).first().click();
  await page.getByRole('button', { name: /^Redo/ }).press('Enter');
  await page.getByRole('button', { name: /^Save/ }).filter({ hasNotText: 'copy' }).first().click();
  await expect(page.locator('footer')).toContainText('Saved');
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.getByRole('tab', { name: /^Export/ }).click();
  await expect(report).toContainText('1 change since the import · 1 updated');
  expect((await saved(page)).bytes.equals(want)).toBe(true);
});

test('an XSD: a change that its key does not allow is refused with the line, looked at, cancelled, and then taken back. The others stay', async ({ page }) => {
  await simple(page, { name: 'keyed.xsd', mimeType: 'application/xml', buffer: latin(KEYED) }, true);
  await toFields(page);
  await rename(page, 'note', 'text');
  await page.getByRole('treeitem', { name: /^nr\b/ }).first().click();
  await page.getByLabel('Required', { exact: true }).selectOption('No');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  const report = form(page).getByRole('region', { name: 'Report' }), look = report.getByRole('button', { name: 'Undo this change…' });
  await expect(report).toContainText('2 changes since the import · 1 conflict · 1 no problem');
  await expect(report).toContainText('Messages without this would still be refused by the rule "byNumber" (key, line 18)');
  await expect(save(page)).toBeDisabled();
  await expect(page.getByRole('region', { name: /^(Exported schema|What changed)$/ })).toHaveCount(0);
  await look.press('Enter');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await report.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(save(page)).toBeDisabled();
  await look.press('Enter');
  await report.getByRole('button', { name: 'Apply' }).press('Enter');
  await expect(save(page)).toBeEnabled();
  expect((await saved(page)).bytes.equals(latin(KEYED.replace('name="note"', 'name="text"')))).toBe(true);
});

const PARTS = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:s="urn:s" targetNamespace="urn:s" elementFormDefault="qualified">
  <xs:element name="ship">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="from" type="s:Place"/>
        <xs:element name="to" type="s:Place"/>
        <xs:element ref="s:note"/>
        <xs:element name="box" maxOccurs="9">
          <xs:complexType>
            <xs:sequence>
              <xs:element ref="s:note" minOccurs="0"/>
            </xs:sequence>
            <xs:attribute name="nr" type="s:Nr" use="required"/>
          </xs:complexType>
        </xs:element>
      </xs:sequence>
    </xs:complexType>
    <xs:key name="byNumber">
      <xs:selector xpath="s:box"/>
      <xs:field xpath="@nr"/>
    </xs:key>
  </xs:element>
  <xs:element name="old" type="s:Place"/>
  <xs:element name="note" type="xs:string"/>
  <xs:complexType name="Place">
    <xs:sequence>
      <xs:element name="town" type="xs:string"/>
    </xs:sequence>
    <xs:attribute name="nr" type="s:Nr"/>
  </xs:complexType>
  <xs:simpleType name="Nr">
    <xs:restriction base="xs:string">
      <xs:maxLength value="9"/>
    </xs:restriction>
  </xs:simpleType>
</xs:schema>
`;
test('an XSD: a field of a shared type changes for all uses only after everything that it affects was shown, with the keyboard, and undo, redo and opening again keep it right', async ({ page }) => {
  await simple(page, { name: 'ship.xsd', mimeType: 'application/xml', buffer: Buffer.from(PARTS) }, true);
  await page.getByText('Definitions', { exact: true }).first().click();
  await page.getByRole('treeitem', { name: /^Place\b/ }).first().press('ArrowRight');
  await rename(page, 'town', 'city');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).press('Enter');
  const report = form(page).getByRole('region', { name: 'Report' }), would = report.getByRole('region', { name: 'What this means: change for all uses' }), apply = would.getByRole('button', { name: 'Apply' }), box = would.getByRole('checkbox', { name: 'I have seen what gets this change in the original, and that there can be more' });
  await expect(report).toContainText('1 change since the import · 1 to confirm');
  await expect(report).toContainText('No file is made before each change of a shared part is confirmed.');
  await expect(report).toContainText('It is in "Place", which is used in 3 places');
  await expect(save(page)).toBeDisabled();
  await report.getByRole('button', { name: 'Look at what it affects and confirm…' }).press('Enter');
  await expect(would.getByRole('list', { name: 'Uses of element "town" in type "Place"' }).getByRole('listitem')).toHaveCount(3);
  await expect(would.getByRole('list', { name: 'Messages with element "town" in type "Place"' }).getByRole('listitem')).toHaveText([/^Messages that start with "ship", line 2/, /^Messages that start with "old", line 23/]);
  await expect(would).toContainText('that copy would be a new part with new IDs');
  await expect(would).toContainText('Not known: other files that use this original, messages that name a type with "xsi:type", and programs that read or write these messages.');
  await expect(would).toContainText('No mapping or integration that could be read uses these parts.');
  await expect(would).not.toContainText(/\bAPI\b|operation|compatible|safe/);
  await expect(apply).toBeDisabled();
  await expect(would).toContainText('Confirm the change of the shared part first');
  if (process.env.SHOT) { await page.setViewportSize({ width: 1500, height: 1700 }); await would.screenshot({ path: process.env.SHOT }); }
  for (const colorScheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme }); expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]); }
  await box.press('Space');
  await apply.press('Enter');
  await expect(save(page)).toBeEnabled();
  const want = PARTS.replace('name="town"', 'name="city"');
  expect((await saved(page)).bytes.toString()).toBe(want);
  await step(page, /^ship/, 'Undo');
  await expect(save(page)).toBeDisabled();
  await step(page, /^ship/, 'Redo');
  await expect(save(page)).toBeEnabled();
  await page.getByRole('tab', { name: /^ship/ }).first().click();
  await page.getByRole('button', { name: /^Save/ }).filter({ hasNotText: 'copy' }).first().click();
  await expect(page.locator('footer')).toContainText('Saved');
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.getByRole('tab', { name: /^Export/ }).click();
  await expect(report).toContainText('1 decision about the original');
  expect((await saved(page)).bytes.toString()).toBe(want);
});

const FILES: Record<string, string> = {
  'ship.xsd': `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:s="urn:s" xmlns:o="urn:o" targetNamespace="urn:s" elementFormDefault="qualified">
  <xs:include schemaLocation="place.xsd"/>
  <xs:import namespace="urn:o" schemaLocation="old.xsd"/>
  <xs:element name="ship">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="to" type="s:Place" maxOccurs="9"/>
      </xs:sequence>
    </xs:complexType>
    <xs:key name="byTown">
      <xs:selector xpath="s:to"/>
      <xs:field xpath="s:town"/>
    </xs:key>
  </xs:element>
</xs:schema>
`,
  'place.xsd': `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" elementFormDefault="qualified">
  <xs:complexType name="Place">
    <xs:sequence>
      <xs:element name="town" type="xs:string"/>
    </xs:sequence>
  </xs:complexType>
</xs:schema>
`.replaceAll('\n', '\r\n'),
  'old.xsd': `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:o="urn:o" targetNamespace="urn:o" elementFormDefault="qualified">
  <xs:include schemaLocation="place.xsd"/>
  <xs:element name="old" type="o:Place"/>
</xs:schema>
`,
};
test('an XSD in several files: each file that would change is named before it is confirmed, with the keyboard, and all others come back as they are', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await choose(page, 'Choose files', Object.entries(FILES).map(([name, text]) => ({ name, mimeType: 'application/xml', buffer: Buffer.from(text) })));
  await page.getByLabel('Main file').selectOption('ship.xsd');
  await form(page).getByRole('checkbox', { name: /^I have seen/ }).check();
  await form(page).getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /^Save \d+ files$/ }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  await page.getByText('Definitions', { exact: true }).first().click();
  await page.getByRole('treeitem', { name: /^Place\b/ }).first().press('ArrowRight');
  await rename(page, 'town', 'city');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).press('Enter');
  const report = form(page).getByRole('region', { name: 'Report' }), would = report.getByRole('region', { name: 'What this means: change for all uses' });
  await expect(report).toContainText('Its file has no namespace, and counts for 2 of them');
  await expect(save(page)).toBeDisabled();
  await report.getByRole('button', { name: 'Look at what it affects and confirm…' }).press('Enter');
  await expect(would).toContainText('2 files change: ship.xsd, place.xsd. All others stay as they are, byte for byte.');
  await expect(would).toContainText('urn:s'); await expect(would).toContainText('urn:o');
  await expect(would.getByRole('list', { name: 'Uses of element "town" in type "Place"' }).getByRole('listitem')).toContainText([/ship\.xsd/, /old\.xsd/]);
  if (process.env.SHOT) { await page.setViewportSize({ width: 1500, height: 1700 }); await would.screenshot({ path: process.env.SHOT }); }
  for (const colorScheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme }); expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]); }
  for (const box of await would.getByRole('checkbox').all()) await box.press('Space');
  await would.getByRole('button', { name: 'Apply' }).press('Enter');
  await expect(save(page)).toBeEnabled();
  const file = await saved(page);
  expect(file.name).toBe('ship-0.1.zip');
  expect(unpacked(file.at)).toEqual({ ...FILES, 'ship.xsd': FILES['ship.xsd'].replace('xpath="s:town"', 'xpath="s:city"'), 'place.xsd': FILES['place.xsd'].replace('name="town"', 'name="city"') });
});

test('an XSD: a shared limit that a key compares needs both confirmations, and a reference can get a part of its own', async ({ page }) => {
  await simple(page, { name: 'ship.xsd', mimeType: 'application/xml', buffer: Buffer.from(PARTS) }, true);
  await page.getByText('Definitions', { exact: true }).first().click();
  await page.getByRole('treeitem', { name: /^Nr\b/ }).first().click();
  await page.getByLabel('Maximum length', { exact: true }).fill('5');
  await page.keyboard.press('Enter');
  await page.getByRole('treeitem', { name: /^ship\b/ }).last().press('ArrowRight');
  await rename(page, 'note', 'remark');
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).click();
  const report = form(page).getByRole('region', { name: 'Report' }), would = report.getByRole('region', { name: 'What this means: change for all uses' }), apply = would.getByRole('button', { name: 'Apply' });
  await expect(report).toContainText('2 changes since the import · 2 to confirm');
  await report.getByRole('group', { name: 'What can be done about ship / note' }).getByRole('button', { name: 'Give this use a copy of its own…' }).press('Enter');
  const copy = report.getByRole('region', { name: 'What this means: Give this use a copy of its own' });
  await expect(copy).toContainText('This use does not refer to the global element "note" any more');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await copy.getByRole('button', { name: 'Apply' }).press('Enter');
  await expect(report).toContainText('2 changes since the import · 1 to confirm');
  await report.getByRole('button', { name: 'Look at what it affects and confirm…' }).press('Enter');
  await expect(would.getByRole('list', { name: 'Rules about type "Nr"' })).toContainText('The key "byNumber", line 18: It compares this value.');
  await would.getByRole('checkbox', { name: /^I have seen what gets this change/ }).check();
  await expect(apply).toBeDisabled();
  await expect(would).toContainText('Confirm the rules that compare values first');
  await would.getByRole('checkbox', { name: 'I have seen what this means for 1 rule that compares values' }).check();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await apply.click();
  await expect(save(page)).toBeEnabled();
  expect((await saved(page)).bytes.toString()).toBe(PARTS.replace('value="9"', 'value="5"').replace('<xs:element ref="s:note"/>', '<xs:element name="remark" type="xs:string"/>'));
});

const ORDERED = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="ship">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="nr" type="xs:string"/>
        <xs:element name="from" type="Place"/>
        <xs:element name="to" type="Place"/>
        <!-- Only for the port -->
        <xs:element name="dock" type="xs:string"/>
      </xs:sequence>
    </xs:complexType>
  </xs:element>
  <xs:complexType name="Place">
    <xs:sequence>
      <xs:element name="town" type="xs:string"/>
      <xs:element name="land" type="xs:string"/>
    </xs:sequence>
  </xs:complexType>
</xs:schema>
`;
test('an XSD: a new field gets its place in the order, one is taken out, and a shared type asks first, with the keyboard', async ({ page }) => {
  await simple(page, { name: 'ship.xsd', mimeType: 'application/xml', buffer: Buffer.from(ORDERED) });
  const add = async (after: RegExp, name: string) => { await form(page).getByRole('treeitem', { name: after }).first().press('Enter'); await form(page).getByRole('button', { name: 'Add field' }).press('Enter'); await page.keyboard.type(name); await page.keyboard.press('Enter'); await expect(form(page).getByRole('treeitem', { name: new RegExp(`^${name}\\b`) }).first()).toBeVisible(); };
  await form(page).getByRole('treeitem', { name: /^ship\b/ }).last().press('ArrowRight');
  await add(/^nr\b/, 'line');
  await form(page).getByRole('treeitem', { name: /^dock\b/ }).first().press('Enter');
  await form(page).getByRole('button', { name: 'Remove this field' }).press('Enter');
  await expect(form(page).getByRole('treeitem', { name: /^dock\b/ })).toHaveCount(0);
  await about(page);
  await page.getByRole('button', { name: 'Export this schema' }).press('Enter');
  const report = form(page).getByRole('region', { name: 'Report' }), changed = page.getByRole('region', { name: 'What changed' }), would = report.getByRole('region', { name: 'What this means: change for all uses' });
  await expect(report).toContainText('2 changes since the import · 2 updated');
  await expect(report).toContainText('It is new in element "ship", after "nr" and before "from". In messages, it has to be in this place');
  await expect(report).toContainText('It is in line 7 of the new ship.xsd');
  await expect(report).toContainText('Messages with "dock" do not fit any more');
  await expect(report).toContainText('The comment above it stays in the file');
  await expect(changed).toContainText('<xs:element name="line" type="xs:string" minOccurs="0"/>');
  await expect(report.getByRole('list', { name: 'Places in ship.xsd' }).getByRole('listitem')).toContainText([/new, next to line 6/, /taken out, line 10/]);
  for (const colorScheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme }); expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]); }
  if (process.env.SHOT) { await page.setViewportSize({ width: 1500, height: 1100 }); await page.screenshot({ path: `${process.env.SHOT}-1.png` }); }
  const first = ORDERED.replace('name="nr" type="xs:string"/>\n', 'name="nr" type="xs:string"/>\n        <xs:element name="line" type="xs:string" minOccurs="0"/>\n').replace('        <xs:element name="dock" type="xs:string"/>\n', '');
  expect((await saved(page)).bytes.toString()).toBe(first);
  // The type of a place is used twice, so both get the new field.
  await page.getByRole('tab', { name: /^ship/ }).first().click();
  await form(page).getByRole('treeitem', { name: /^from\b/ }).first().press('ArrowRight');
  await add(/^town\b/, 'code');
  await page.getByRole('tab', { name: /^Export/ }).click();
  await expect(report).toContainText('3 changes since the import · 1 to confirm · 2 no problem');
  await expect(save(page)).toBeDisabled();
  await report.getByRole('button', { name: 'Look at what it affects and confirm…' }).press('Enter');
  await expect(would).toContainText('"Place"');
  await expect(report).toContainText('It is new in type "Place", after "town" and before "land". In messages, it has to be in this place');
  if (process.env.SHOT) await would.screenshot({ path: `${process.env.SHOT}-2.png` });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  for (const box of await would.getByRole('checkbox').all()) await box.press('Space');
  await would.getByRole('button', { name: 'Apply' }).press('Enter');
  await expect(save(page)).toBeEnabled();
  expect((await saved(page)).bytes.toString()).toBe(first.replace('name="town" type="xs:string"/>\n', 'name="town" type="xs:string"/>\n      <xs:element name="code" type="xs:string" minOccurs="0"/>\n'));
});
