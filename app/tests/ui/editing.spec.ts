import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { exampleFiles } from '../domain/examples';

const from = (folder: string) => exampleFiles().filter(f => f.path.startsWith(`${folder}/`)).map(f => ({ path: f.path.slice(folder.length + 1), text: f.text! }));
const ORDER = from('bmdl-draft/order-to-invoice'), FILE = 'mapping.bmdl.json', original = ORDER.find(f => f.path === FILE)!.text;

const problems: string[] = [];
test.use({ viewport: { width: 1500, height: 860 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('pageerror', e => problems.push(String(e)));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
});
test.afterEach(() => expect(problems).toEqual([]));

/** The browser's private file system gives the same kind of folder handle as the folder dialog. */
async function write(page: Page, files: { path: string; text: string }[]) {
  await page.evaluate(async all => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('edit', { create: true });
    for (const f of all) { const steps = f.path.split('/'), name = steps.pop()!; let dir = root; for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: true }); const out = await (await dir.getFileHandle(name, { create: true })).createWritable(); await out.write(f.text); await out.close(); }
  }, files);
}
const read = (page: Page, path = FILE) => page.evaluate(async p => (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('edit')).getFileHandle(p)).getFile().then(f => f.arrayBuffer()).then(b => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b)), path);
async function start(page: Page, files = ORDER) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('edit') }));
  await page.goto('/');
  await write(page, files);
  await page.getByRole('button', { name: 'Open folder' }).click();
}
async function invoice(page: Page, files = ORDER) {
  await start(page, files);
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.getByRole('treeitem', { name: /^Create Invoice: body/ }).click();
  await list.click();
  await page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
}
const field = (page: Page, column: string, name: string) => page.locator(`.document:not(.away) [data-column="${column}"]`).getByRole('treeitem', { name: new RegExp(`^${name},`) });
const cell = (page: Page, name: string) => field(page, 'output', name).locator('.cell');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const hint = (page: Page) => page.locator('.document:not(.away) .hint p');
async function removeCurrency(page: Page) {
  await cell(page, 'currency').getByRole('button').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove this mapping' }).click();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
}
const plain = (text: string) => text.split('\n').map(l => l.trim().replace(/,$/, '')).sort();

test('remove, undo, redo, map with the keyboard, and save', async ({ page }) => {
  await invoice(page);
  await expect(button(page, 'Save')).toBeDisabled();
  await removeCurrency(page);
  await expect(field(page, 'output', 'currency')).toBeFocused();
  await expect(page.getByRole('tab')).toContainText('not saved');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 'currency')).toHaveText('← order.currency');
  await expect(button(page, 'Save')).toBeDisabled();
  await page.keyboard.press('Control+Shift+z');
  await expect(cell(page, 'currency')).toHaveText('not mapped');

  await field(page, 'input:order', 'currency').locator('.name').click();
  await button(page, 'Map to another field').press('Enter');
  await expect(field(page, 'input:order', 'currency')).toBeFocused();
  await expect(hint(page)).toHaveText('Choose the field to connect with currency');
  await field(page, 'output', 'currency').press('Enter');
  await expect(cell(page, 'currency')).toHaveText('← order.currency');
  await expect(page.locator('.selection')).toHaveText('Copy: currency → currency');
  await expect(hint(page)).toHaveText('');
  expect(await read(page)).toBe(original);

  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  await expect(page.getByRole('tab')).not.toContainText('not saved');
  const saved = await read(page);
  expect(saved).not.toBe(original);
  expect(plain(saved)).toEqual(plain(original));
});

test('a field is dragged onto another one, and a filled field says why it is refused', async ({ page }) => {
  await invoice(page);
  const source = field(page, 'input:order', 'currency').locator('.name');
  await source.dragTo(field(page, 'output', 'currency').locator('.name'));
  await expect(hint(page)).toHaveText('currency is already filled. Remove its mapping first');
  await expect(button(page, 'Save')).toBeDisabled();
  await removeCurrency(page);
  await source.dragTo(field(page, 'output', 'currency').locator('.name'));
  await expect(cell(page, 'currency')).toHaveText('← order.currency');
  // Scroll positions and the open rows stay: the document is not built again.
  await expect(field(page, 'input:order', 'sku')).toBeVisible();
});

test('a type that does not fit is made with a warning; Escape cancels', async ({ page }) => {
  await invoice(page);
  await removeCurrency(page);
  await field(page, 'input:order', 'orderDate').locator('.name').click();
  await button(page, 'Map to another field').click();
  await page.keyboard.press('Escape');
  await expect(hint(page)).toHaveText('');
  await button(page, 'Map to another field').click();
  await field(page, 'output', 'currency').locator('.name').click();
  await expect(hint(page)).toContainText('Added, with a warning');
  await expect(cell(page, 'currency')).toHaveText('← order.orderDate');
});

test('a list is mapped first, then its fields', async ({ page }) => {
  await invoice(page);
  await cell(page, 'lines').getByRole('button').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove the loop and the 3 operations in it' }).click();
  await field(page, 'input:order', 'sku').locator('.name').dragTo(field(page, 'output', 'sku').locator('.name'));
  await expect(hint(page)).toHaveText('sku is inside the list lines. Map a list to lines first');
  await field(page, 'input:order', 'lines').locator('.name').dragTo(field(page, 'output', 'lines').locator('.name'));
  await expect(cell(page, 'lines')).toHaveText('for each order.lines as line');
  await field(page, 'input:order', 'sku').locator('.name').dragTo(field(page, 'output', 'sku').locator('.name'));
  await expect(cell(page, 'sku')).toHaveText('← line.sku');
});

test('a file that something else changed is not overwritten without a decision', async ({ page }) => {
  await invoice(page);
  await removeCurrency(page);
  const outside = original.replace('Create Invoice: body', 'Renamed outside');
  await write(page, [{ path: FILE, text: outside }]);
  const question = page.getByRole('alertdialog');
  await button(page, 'Save').click();
  await expect(question).toContainText('was changed by something else');
  await expect(question.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  expect(await read(page)).toBe(outside);
  await expect(page.locator('footer')).toContainText('Not saved');

  await button(page, 'Save').click();
  await question.getByRole('button', { name: 'Load it and lose my changes' }).click();
  await expect(page.getByRole('tab')).toContainText('Renamed outside');
  await expect(cell(page, 'currency')).toHaveText('← order.currency');
  expect(await read(page)).toBe(outside);

  await removeCurrency(page);
  await write(page, [{ path: FILE, text: original }]);
  await button(page, 'Save').click();
  await question.getByRole('button', { name: 'Overwrite it with my version' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
  expect(await read(page)).toContain('Renamed outside');
  expect(await read(page)).not.toContain('op_currency');
});

test('changes are not lost by closing or reloading the project; the mark at the start of a file is kept', async ({ page }) => {
  await invoice(page, ORDER.map(f => f.path === FILE ? { ...f, text: `\uFEFF${f.text}` } : f));
  await removeCurrency(page);
  for (const name of ['Close project', 'Reload']) {
    await button(page, name).click();
    await expect(page.getByRole('alertdialog')).toContainText('mapping.bmdl.json has changes that are not saved');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(cell(page, 'currency')).toHaveText('not mapped');
  }
  await button(page, 'Save').click();
  await expect(page.locator('footer')).toContainText('Saved');
  expect((await read(page)).startsWith('\uFEFF{')).toBe(true);
  await button(page, 'Close project').click();
  await expect(page.getByRole('heading', { name: 'Open a project' })).toBeVisible();
});

test('a mapping that is used in several places is changed only after a question', async ({ page }) => {
  // The body mapping reuses the one for the path twice.
  const doc = JSON.parse(original), use = (n: number) => ({ id: `op_use_${n}`, use: { mapping: 'map_invoice_body', inputs: { order: { from: 'order' }, customer: { from: 'customer' }, priceList: { from: 'priceList' } } } });
  doc.mappings.push({ ...doc.mappings[1], id: 'map_a', name: 'A', let: [], operations: [use(1)] }, { ...doc.mappings[1], id: 'map_b', name: 'B', let: [], operations: [use(2)] });
  await invoice(page, ORDER.map(f => f.path === FILE ? { ...f, text: JSON.stringify(doc, null, 2) } : f));
  await cell(page, 'currency').getByRole('button').click();
  const removal = page.getByRole('dialog').getByRole('button', { name: 'Remove this mapping' }), question = page.getByRole('alertdialog');
  await removal.click();
  await expect(question).toContainText('The mapping "Create Invoice: body" is used in 2 places. A change applies to all of them.');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(cell(page, 'currency')).toHaveText('← order.currency');
  await removal.click();
  await question.getByRole('button', { name: 'Change it everywhere' }).click();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
});

test('in an integration, the mapping file behind the message is changed', async ({ page }) => {
  const files = from('bmdl-draft/invoice-integration');
  await start(page, files);
  await page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem').click();
  await page.getByRole('radio', { name: 'Details' }).check({ force: true });
  await page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
  const target = field(page, 'call_billing_sapi', 'firstName').first();
  await target.locator('.cell').getByRole('button').click();
  await page.getByRole('dialog').getByRole('button', { name: /^Remove/ }).click();
  await expect(target.locator('.cell')).toHaveText('not mapped');
  await expect(page.locator('footer')).toContainText('Not saved');
  await page.keyboard.press('Control+z');
  await expect(target.locator('.cell')).toHaveText('← customer.data.firstName');
});

for (const colorScheme of ['light', 'dark'] as const) test(`no accessibility problems while editing, ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await invoice(page);
  const scan = async () => { const { violations } = await new AxeBuilder({ page }).options({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], rules: { 'label-content-name-mismatch': { enabled: true } } }).analyze(); expect(violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([]); };
  await cell(page, 'currency').getByRole('button').click();
  await scan();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove this mapping' }).click();
  await field(page, 'input:order', 'currency').locator('.name').click();
  await button(page, 'Map to another field').click();
  await button(page, 'Close project').click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await scan();
});
