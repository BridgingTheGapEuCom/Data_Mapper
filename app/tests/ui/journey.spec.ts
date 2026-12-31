import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The whole way of an API or an XSD with several files: import, change, compare, confirm, export, save, and all of it again after
// the application was opened again. With the keyboard only. The other tests look at the single steps.

const problems: string[] = [];
test.use({ actionTimeout: 6000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); });
test.afterEach(() => expect(problems).toEqual([]));

const old = { swagger: '2.0', info: { title: 'Old', version: '1' }, paths: { '/orders': { get: { operationId: 'list', responses: { 200: { description: 'x', schema: { $ref: 'common/order.json#/definitions/Order' } } } }, post: { operationId: 'make', parameters: [{ name: 'body', in: 'body', schema: { $ref: 'common/order.json#/definitions/Order' } }], responses: { 204: { description: 'x' } } } } } };
const order = { definitions: { Order: { type: 'object', required: ['number'], properties: { number: { type: 'string' }, note: { type: 'string' }, before: { $ref: '#/definitions/Order' } } } } };
const text = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`, sample = path.resolve(import.meta.dirname, '../samples/shop');
const xsd = (ns: string, more: string, inner: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns="${ns}" targetNamespace="${ns}" elementFormDefault="qualified"${more}>\n${inner}\n</xs:schema>\n`;
const place = (ns: string) => xsd(ns, '', '  <!-- Where it is -->\n  <xs:complexType name="Place">\n    <xs:sequence>\n      <xs:element name="town" type="xs:string"/>\n      <xs:element name="land" type="xs:string" minOccurs="0"/>\n    </xs:sequence>\n  </xs:complexType>');
const ship = (prefix: string, head: string) => `  ${head}\n  <xs:element name="ship">\n    <xs:complexType>\n      <xs:sequence>\n        <xs:element name="from" type="${prefix}Place"/>\n        <xs:element name="to" type="${prefix}Place"/>\n      </xs:sequence>\n    </xs:complexType>\n  </xs:element>`;
const JOURNEYS = [
  { theme: 'light', version: 'XSD with "xs:include"', main: 'ship.xsd', other: 'common/place.xsd', files: { 'ship.xsd': xsd('urn:s', '', ship('', '<xs:include schemaLocation="common/place.xsd"/>')), 'common/place.xsd': place('urn:s') }, type: 'ship', inside: 'from', from: 'town', to: 'city' },
  { theme: 'dark', version: 'XSD with "xs:import"', main: 'ship.xsd', other: 'common/place.xsd', files: { 'ship.xsd': xsd('urn:s', ' xmlns:o="urn:o"', ship('o:', '<xs:import namespace="urn:o" schemaLocation="common/place.xsd"/>')), 'common/place.xsd': place('urn:o') }, type: 'ship', inside: 'from', from: 'town', to: 'city' },
  { theme: 'light', version: '2.0, JSON', main: 'api.json', other: 'common/order.json', files: { 'api.json': text(old), 'common/order.json': text(order) }, type: 'Order', from: 'number', to: 'code' },
  { theme: 'dark', version: '3.1, YAML', main: 'shop.yaml', other: 'common/problem.yaml', files: Object.fromEntries(['shop.yaml', 'common/problem.yaml'].map(f => [f, fs.readFileSync(path.join(sample, f), 'utf8')])), type: 'Problem', from: 'title', to: 'heading' },
];

const form = (page: Page) => page.locator('.document:not(.away)'), axe = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open folder' }).press('Enter');
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).press('Enter');
}
const picker = (page: Page) => page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true }) }));
async function unpacked(page: Page) {
  const download = page.waitForEvent('download');
  await form(page).getByRole('button', { name: 'Save a copy' }).press('Enter');
  return JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({n:z.read(n).decode() for n in z.namelist()}))', await (await download).path()], { encoding: 'utf8' })) as Record<string, string>;
}
/** Every file of the project, by its path. */
const project = (page: Page) => page.evaluate(async () => {
  const out: Record<string, string> = {}, walk = async (dir: FileSystemDirectoryHandle, at: string) => { for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'file') out[at + name] = await (await (h as FileSystemFileHandle).getFile()).text(); else await walk(h as FileSystemDirectoryHandle, `${at}${name}/`); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('shop'), '');
  return out;
});
const originals = (all: Record<string, string>, files: Record<string, string>) => Object.fromEntries(Object.keys(files).map(f => [f, Object.entries(all).find(([p]) => p.endsWith(`/${f}`))?.[1]]));

for (const j of JOURNEYS) test(`the whole way, ${j.version}, ${j.theme}`, async ({ page }, info) => {
  test.setTimeout(60_000);
  const dir = path.join(info.outputDir, 'api');
  for (const [f, t] of Object.entries(j.files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }
  await page.emulateMedia({ colorScheme: j.theme as 'light' | 'dark' });
  await picker(page);
  await start(page);
  // Import.
  await page.getByRole('button', { name: 'Import', exact: true }).press('Enter');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a folder', exact: true }).press('Enter');
  await (await chooser).setFiles(dir);
  const main = page.getByLabel('Main file'), go = form(page).getByRole('button', { name: 'Import', exact: true });
  await expect(main.or(go).first()).toBeVisible();
  if (await main.isVisible()) { await main.focus(); await main.selectOption(j.main); }
  await expect(go).toBeVisible({ timeout: 15_000 });
  const seen = form(page).getByRole('checkbox', { name: /^I have seen/ });
  await expect(form(page).getByText('Reading…')).toHaveCount(0);
  if (await seen.count()) await seen.press('Space');
  await axe(page);
  await go.press('Enter');
  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  expect(originals(await project(page), j.files)).toEqual(j.files);
  // Change.
  await page.getByRole('treeitem', { name: new RegExp(`^${j.type}\\b`) }).first().press('ArrowRight');
  if ('inside' in j) await page.getByRole('treeitem', { name: new RegExp(`^${j.inside}\\b`) }).first().press('ArrowRight');
  await page.getByRole('treeitem', { name: new RegExp(`^${j.from}\\b`) }).first().press('Enter');
  await page.getByLabel('Name', { exact: true }).fill(j.to);
  await page.keyboard.press('Enter');
  // Compare.
  await page.getByRole('button', { name: 'About this schema' }).press('Enter');
  await page.getByRole('button', { name: 'Compare with the original' }).press('Enter');
  const changes = page.getByRole('region', { name: /^The original compared with/ });
  // The page reads a second time if the import took only a part. What counts is what stays.
  await expect(changes).toBeVisible();
  await expect(form(page).getByText('Reading…')).toHaveCount(0);
  await expect(changes).toContainText('Only in the original: 1');
  await expect(changes).toContainText('Only in the schema: 1');
  await axe(page);
  await page.getByRole('tab', { selected: true }).press('ArrowLeft');
  // Look at the confirmation, and leave it: nothing is decided.
  await page.getByRole('button', { name: 'Export this schema' }).press('Enter');
  const report = page.getByRole('region', { name: 'Report' }), look = report.getByRole('button', { name: /^(Look at the operations and confirm|Look at what it affects and confirm|Change .*for all uses)…$/ }).first(), would = report.getByRole('region', { name: /^What this means: change/ });
  const save = form(page).getByRole('button', { name: 'Save a copy' });
  await look.press('Enter');
  await expect(would.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await axe(page);
  await would.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(would).toHaveCount(0);
  await expect(save).toBeDisabled();
  // Confirm, compare, export.
  await look.press('Enter');
  await expect(would.getByRole('checkbox').first()).toBeVisible();
  for (const box of await would.getByRole('checkbox').all()) await box.press('Space');
  await would.getByRole('button', { name: 'Apply' }).press('Enter');
  await expect(save).toBeEnabled();
  await expect(page.getByRole('region', { name: 'What changed' })).toContainText(`${j.other}, line`);
  await expect(page.getByRole('region', { name: 'Files' })).toContainText('Files: 1 changed, and 1 stays as it is, byte for byte.');
  await axe(page);
  const first = await unpacked(page);
  expect(first).toEqual({ ...j.files, [j.other]: j.files[j.other as keyof typeof j.files].replaceAll(new RegExp(`\\b${j.from}\\b`, 'g'), j.to) });
  // Save, and open the application again: the decision is there, and the result is the same.
  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  const saved = await project(page);
  expect(originals(saved, j.files)).toEqual(j.files);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open folder' }).press('Enter');
  await expect(page.getByRole('tab', { selected: true })).toContainText('Export:');
  await expect(save).toBeEnabled();
  expect(await unpacked(page)).toEqual(first);
  expect(await project(page)).toEqual(saved);
});

for (const kind of ['OpenAPI', 'XSD'] as const) test(`writing into a large original can be stopped, the window can be used in the meantime, and it can be tried again: ${kind}`, async ({ page }) => {
  test.setTimeout(60_000);
  const n = 1500, names = Array.from({ length: n }, (_, i) => `Type${i}`), ref = (k: number) => ({ $ref: `#/components/schemas/Type${k % n}` });
  const api = { openapi: '3.0.3', info: { title: 'Big', version: '1' }, paths: Object.fromEntries(names.map((t, i) => [`/${t}`, { get: { responses: { 200: { description: 'x', content: { 'application/json': { schema: ref(i) } } } } } }])), components: { schemas: Object.fromEntries(names.map((t, i) => [t, { type: 'object', properties: { ...Object.fromEntries(Array.from({ length: 8 }, (_, k) => [`field${k}`, { type: 'string', description: 'A short description' }])), ...i + 1 < n && i % 5 < 4 && { next: ref(i + 1) } } }])) } };
  const types = names.map((t, i) => `  <xs:complexType name="${t}">\n    <xs:sequence>\n      <xs:element name="field${i}" type="xs:string"/>\n      <xs:element name="next" type="Type${(i + 1) % n}" minOccurs="0"/>\n      <xs:element name="other" type="Type${(i + 7) % n}" minOccurs="0" maxOccurs="unbounded"/>\n    </xs:sequence>\n  </xs:complexType>`);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'btg-')), kind === 'XSD' ? 'big.xsd' : 'big.json');
  fs.writeFileSync(file, kind === 'XSD' ? `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">\n${types.join('\n')}\n</xs:schema>\n` : text(api));
  await picker(page);
  await start(page);
  await page.getByRole('button', { name: 'Import', exact: true }).press('Enter');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose files', exact: true }).press('Enter');
  await (await chooser).setFiles(file);
  const go = form(page).getByRole('button', { name: 'Import', exact: true });
  await expect(go).toBeEnabled({ timeout: 25_000 });
  await go.press('Enter');
  await page.getByRole('treeitem', { name: /^Type0\b/ }).first().press('ArrowRight');
  await page.getByRole('treeitem', { name: /^field0\b/ }).first().press('Enter');
  await page.getByRole('textbox', { name: 'Description' }).fill('Said');
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'About this schema' }).press('Enter');
  await page.getByRole('button', { name: 'Export this schema' }).press('Enter');
  await form(page).getByRole('button', { name: 'Stop' }).press('Enter');
  await expect(form(page).getByRole('alert')).toContainText('Stopped');
  const save = form(page).getByRole('button', { name: 'Save a copy' });
  await expect(save).toBeDisabled();
  await page.evaluate(() => { let last = performance.now(); const w = Object.assign(window, { longest: 0 }), tick = () => { const now = performance.now(); w.longest = Math.max(w.longest, now - last); last = now; requestAnimationFrame(tick); }; tick(); });
  await form(page).getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(save).toBeEnabled({ timeout: 25_000 });
  expect(await page.evaluate(() => (window as unknown as { longest: number }).longest)).toBeLessThan(1500);
  await expect(page.getByRole('region', { name: 'What changed' })).toContainText('Said');
});
