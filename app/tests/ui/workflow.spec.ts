import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

// The whole way of an architect in one project: import several files, look, change UDM, document a mapping, look at what the
// checker found, save, open again, compare with the original, and export. Once with the mouse in light, once with the
// keyboard in dark. The keyboard also uses everything only through the focus.

const orders = path.resolve(import.meta.dirname, '../samples/orders'), source = (f: string) => fs.readFileSync(path.join(orders, f), 'utf8');
const problems: string[] = [];
test.use({ viewport: { width: 1600, height: 1000 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); }); });
test.afterEach(() => expect(problems).toEqual([]));

type Folder = Record<string, string>;
const folder = (page: Page): Promise<Folder> => page.evaluate(async () => {
  const out: Folder = {}, walk = async (dir: FileSystemDirectoryHandle, at: string): Promise<void> => { for await (const [n, h] of dir.entries()) if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}${n}/`); else out[at + n] = await (await (h as FileSystemFileHandle).getFile()).text(); };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('way'), '');
  return out;
});
async function open(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open folder' }).click();
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }), footer = (page: Page) => page.locator('footer');
const front = (page: Page) => page.locator('.document:not(.away)'), axe = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

for (const way of ['mouse, light', 'keyboard, dark'] as const) test(`from the import to the export: ${way}`, async ({ page }) => {
  test.setTimeout(90_000);
  const keys = way.startsWith('keyboard'), use = (l: Locator, key = 'Enter') => keys ? l.press(key) : l.click();
  // With the keyboard, the arrows go from tab to tab.
  const to = async (name: RegExp) => {
    if (!keys) return page.getByRole('tab', { name }).click();
    for (let i = await page.getByRole('tab').count(); i > 0 && await page.getByRole('tab', { name }).getAttribute('aria-selected') !== 'true'; i--) await page.getByRole('tab', { selected: true }).press('ArrowRight');
    await expect(page.getByRole('tab', { name })).toBeFocused();
  };
  await page.emulateMedia({ colorScheme: keys ? 'dark' : 'light' });
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('way', { create: true }) }));
  await open(page);

  // Import: two files, one refers to the other.
  await use(page.getByRole('navigation').getByRole('button', { name: 'Schemas' }));
  await use(button(page, 'Import'));
  const chooser = page.waitForEvent('filechooser');
  await use(button(page, 'Choose a folder'));
  await (await chooser).setFiles(orders);
  await page.getByLabel('Main file').selectOption('schemas/orders.json');
  await page.getByLabel('Name', { exact: true }).fill('Orders');
  await expect(page.getByRole('region', { name: 'Report' }).getByRole('heading')).toContainText('facts preserved');
  await axe(page);
  await use(front(page).getByRole('button', { name: 'Import', exact: true }));
  await expect(page.getByRole('tab', { name: /^Orders ?, not saved/ })).toBeFocused();

  // Look at it, and change UDM.
  const rename = async (from: string, to: string) => {
    const f = front(page).getByRole('treeitem', { name: new RegExp(`^${from}\\b`) }).first();
    if (keys) await f.press('Space'); else await f.click();
    await page.getByLabel('Name', { exact: true }).fill(to);
    await page.keyboard.press('Enter');
    await expect(front(page).getByRole('treeitem', { name: new RegExp(`^${to}\\b`) }).first()).toBeVisible();
  };
  const order = front(page).getByRole('treeitem', { name: /^order,/ }).first();
  if (keys) await order.press('ArrowRight'); else await order.dblclick();
  await rename('paid', 'settled');
  await axe(page);
  await use(button(page, 'Save 4 files'));
  await expect(footer(page)).toContainText('Saved');

  // Document a mapping: the name of the customer goes to a field with a limit.
  await use(page.getByRole('navigation').getByRole('button', { name: 'Mappings' }));
  await use(button(page, 'New mapping'));
  await page.getByLabel('Name', { exact: true }).first().fill('Copy of an order');
  const pick = async (box: string, text: RegExp) => { const s = page.getByLabel(box, { exact: true }); await s.selectOption((await s.locator('option', { hasText: text }).first().getAttribute('value'))!); };
  await pick('Fills', /Order/);
  await pick('Definition', /Order/);
  await use(button(page, 'Create mapping'));
  await expect(page.getByRole('tab', { selected: true })).toContainText('Copy of an order');
  const field = (column: 'input' | 'output', name: string) => front(page).locator(column === 'output' ? '[data-column="output"]' : '[data-column^="input:"]').getByRole('treeitem', { name: new RegExp(`^${name}\\b`) }).first();
  const map = async (from: string, to: string) => { await use(field('input', from), 'Space'); await use(button(page, 'Map to another field')); await use(field('output', to)); };
  await (keys ? field('input', 'customer').press('ArrowRight') : field('input', 'customer').dblclick());
  await map('name', 'number');
  await map('total', 'total');
  await expect(footer(page)).toContainText('2 mapped');

  // What the checker found: the customer can be missing, and a name without a limit may be longer than 20 characters.
  await expect(footer(page)).toContainText(/0 errors\s*1 warning/);
  await use(field('output', 'number').locator('.cell').getByRole('button').first());
  const card = page.getByRole('dialog');
  await expect(card).toContainText('the target allows at most 20 characters', { ignoreCase: true });
  await expect(card).toContainText('Warning');
  await axe(page);
  await use(button(page, 'Accept…'));
  await card.getByLabel('Reason for accepting this warning').fill('There is always a customer');
  await page.keyboard.press('Enter');
  await expect(footer(page)).toContainText(/0 errors\s*0 warnings/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(footer(page)).toContainText('1 warning');
  await page.keyboard.press('Control+Shift+z');
  await expect(footer(page)).toContainText('0 warnings');

  // The schema changes, and the mapping still means the same field.
  await to(/^Orders/);
  await rename('number', 'orderNumber');
  await to(/^Copy of an order/);
  await expect(field('output', 'orderNumber').locator('.cell')).toContainText('name');
  await expect(footer(page)).toContainText(/0 errors\s*0 warnings/);
  await axe(page);
  await use(page.getByRole('button', { name: /^Save \d files$/ }));
  await expect(footer(page)).toContainText('Saved');

  // Open it again: nothing is open to save, and everything is there.
  const saved = await folder(page), at = 'schemas/originals/orders-0.1/', mapping = Object.keys(saved).find(f => f.endsWith('.bmdl.json'))!;
  expect(Object.keys(saved).sort()).toEqual([mapping, `${at}common/types.yaml`, `${at}schemas/orders.json`, 'schemas/orders.source.json', 'schemas/orders.udm.json'].sort());
  await open(page);
  await expect(page.getByRole('tab', { selected: true })).toContainText('Copy of an order');
  await expect(field('output', 'orderNumber').locator('.cell')).toContainText('name');
  await expect(footer(page)).toContainText(/0 errors\s*0 warnings/);
  await expect(button(page, 'Save')).toBeDisabled();
  expect(await folder(page)).toEqual(saved);

  // Compare with the original.
  await to(/^Orders/);
  await use(button(page, 'About this schema'));
  await use(button(page, 'Compare with the original'));
  const compared = page.getByRole('region', { name: /^The original compared with/ });
  await expect(compared).toContainText('Only in the original: 2');
  await expect(compared).toContainText('Only in the schema: 2');
  await axe(page);

  // Export: only the two names are different, and the other file is what it was.
  await to(/^Orders/);
  await expect(front(page)).toContainText('2 changes since the import');
  await use(button(page, 'Export this schema'));
  const copy = front(page).getByRole('button', { name: 'Save a copy' });
  await expect(copy).toBeEnabled();
  await axe(page);
  const download = page.waitForEvent('download');
  await use(copy);
  const got = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({n:z.read(n).decode() for n in z.namelist()}))', await (await download).path()], { encoding: 'utf8' })) as Folder;
  expect(got).toEqual({ 'schemas/orders.json': source('schemas/orders.json').replace('"paid"', '"settled"').replace('"number": {', '"orderNumber": {').replace('["number", "total"]', '["orderNumber", "total"]'), 'common/types.yaml': source('common/types.yaml') });
  expect(await folder(page)).toEqual(saved);
});
