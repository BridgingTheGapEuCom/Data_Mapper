import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { BmdlDocument, IntegrationDocument } from '../../src/domain/formats';
import { exampleFiles } from '../domain/examples';

test.use({ viewport: { width: 1600, height: 900 }, actionTimeout: 5000 });
const problems: string[] = [];
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); });
test.afterEach(() => expect(problems).toEqual([]));

const CUSTOMER = exampleFiles().filter(f => f.path.startsWith('bmdl-draft/customer-integration/')).map(f => ({ path: f.path.slice('bmdl-draft/customer-integration/'.length), text: f.text! }));
async function open(page: Page, files: { path: string; text: string }[]) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('new', { create: true }) }));
  await page.goto('/');
  await write(page, files);
  await page.getByRole('button', { name: 'Open folder' }).click();
}
const write = (page: Page, files: { path: string; text: string }[]) => page.evaluate(async all => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('new', { create: true });
  for (const f of all) {
    const steps = f.path.split('/'), name = steps.pop()!;
    let dir = root;
    for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: true });
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await out.write(f.text);
    await out.close();
  }
}, files);
/** The text of a file in the folder, or nothing. */
const inFolder = (page: Page, path: string) => page.evaluate(async p => {
  let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('new');
  const steps = p.split('/'), name = steps.pop()!;
  try {
    for (const s of steps) dir = await dir.getDirectoryHandle(s);
    return await (await (await dir.getFileHandle(name)).getFile()).text();
  } catch { return undefined; }
}, path);
const list = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const footer = (page: Page) => page.locator('footer');
const panel = (page: Page) => page.getByRole('region', { name: 'Properties', exact: true });
const select = (page: Page, box: string, text: string | RegExp) => async () => { const s = page.getByLabel(box, { exact: true }); await s.selectOption((await s.locator('option', { hasText: text }).first().getAttribute('value'))!); };

test('an integration is made in an empty folder with the keyboard, saved and found again', async ({ page }) => {
  await open(page, []);
  await button(page, 'New integration').press('Enter');
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Give the integration a name');
  await page.keyboard.type('Order to invoice');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Web shop');
  await expect(page.getByLabel('Folder')).toHaveValue('order-to-invoice');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { selected: true })).toContainText('Order to invoice');
  await expect(page.locator('.flow')).toContainText('It makes no calls yet');
  await expect(footer(page)).toContainText('0 errors');
  await expect(footer(page)).toContainText('Not saved');
  expect(await inFolder(page, 'order-to-invoice/integration.json')).toBeUndefined();
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  expect((JSON.parse((await inFolder(page, 'order-to-invoice/integration.json'))!) as IntegrationDocument).name).toBe('Order to invoice');
  // What is in the folder is not taken away by undo.
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await button(page, 'Reload').click();
  await expect(page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem')).toHaveCount(1);
});

test('undo takes a new file away, and a file that is there is never replaced without a question', async ({ page }) => {
  await open(page, []);
  const make = async () => {
    await button(page, 'New integration').click();
    await page.getByLabel('Name', { exact: true }).fill('Orders');
    await page.getByLabel('Started by').fill('Shop');
    await button(page, 'Create integration').click();
  };
  await make();
  await page.getByRole('button', { name: /^Undo new integration/ }).click();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(footer(page)).toContainText('Saved');
  await make();
  await write(page, [{ path: 'orders/integration.json', text: '{"mine": true}' }]);
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('alertdialog')).toContainText('orders/integration.json is in the folder already');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  expect(await inFolder(page, 'orders/integration.json')).toBe('{"mine": true}');
});

test('a mapping is made for a message part, gets its first rule, and is undone as one step', async ({ page }) => {
  await open(page, CUSTOMER);
  await page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem').click();
  await page.locator('[data-call="call_papi"]').click();
  await panel(page).getByRole('button', { name: 'Request · Body' }).click();
  const make = async () => {
    await panel(page).getByLabel('Filled by').selectOption('mapping');
    await panel(page).getByRole('button', { name: 'New mapping' }).click();
    await page.getByLabel('Name', { exact: true }).first().fill('Forward customer');
    await select(page, 'Comes from', /^Message · Payload/)();
    await button(page, 'Create mapping').click();
    await expect(panel(page).getByLabel('Mapping', { exact: true }).locator('option:checked')).toContainText('Forward customer');
  };
  await make();
  await expect(footer(page)).toContainText('0 errors');
  await page.getByRole('button', { name: 'Undo new mapping Forward customer' }).click();
  await expect(panel(page).getByLabel('Filled by')).toHaveValue('');
  await expect(footer(page)).toContainText('Saved');
  await page.getByRole('button', { name: 'Redo new mapping Forward customer' }).click();
  await expect(panel(page).getByLabel('Filled by')).toHaveValue('mapping');
  await panel(page).getByRole('button', { name: 'Open the mapping' }).click();
  const field = (column: string) => page.locator(`[data-column="${column}"]`).getByRole('treeitem', { name: /^firstName/ });
  await field('input:customer').click();
  await button(page, 'Map to another field').click();
  await field('output').click();
  await expect(footer(page)).toContainText('1 mapped');
  await button(page, 'Save 2 files').click();
  await expect(footer(page)).toContainText('Saved');
  const file = JSON.parse((await inFolder(page, 'mappings/forward-customer.bmdl.json'))!) as BmdlDocument, integration = JSON.parse((await inFolder(page, 'integration.json'))!) as IntegrationDocument;
  expect(file.mappings[0].operations).toHaveLength(1);
  expect(integration.mappingFiles!.at(-1)).toEqual({ document: file.id, version: '0.1', path: 'mappings/forward-customer.bmdl.json' });
  // The saved file stays, but the integration can still go back.
  await page.getByRole('tab', { name: /CRM customer/ }).click();
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.getByRole('button', { name: /^Undo new mapping/ }).click();
  await expect(panel(page).getByLabel('Filled by')).toHaveValue('');
  expect(await inFolder(page, 'mappings/forward-customer.bmdl.json')).toBeDefined();
});

test('the form of a new mapping follows the file, and closes when undo takes its message part away', async ({ page }) => {
  await open(page, CUSTOMER);
  await page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem').click();
  await page.locator('[data-call="call_papi"]').click();
  await panel(page).getByRole('button', { name: 'Add call' }).click();
  await page.getByRole('region', { name: 'New call' }).getByLabel('Interface').selectOption('sys_billing/if_billing');
  await button(page, 'Add this call').click();
  await panel(page).getByRole('button', { name: /^Message|^Request/ }).first().click();
  await panel(page).getByLabel('Filled by').selectOption('mapping');
  await panel(page).getByRole('button', { name: 'New mapping' }).click();
  const form = page.getByRole('region', { name: 'New mapping' });
  await expect(form).toBeVisible();
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator('[data-call="call_billing_2"]')).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
});

test('a mapping with two inputs is added to a file that is there', async ({ page }) => {
  await open(page, CUSTOMER);
  await list(page, 'Mappings').click();
  await button(page, 'New mapping').click();
  await page.getByLabel('Name', { exact: true }).first().fill('Two sources');
  await select(page, 'File', 'billing.bmdl.json')();
  await expect(page.getByLabel('New file')).toHaveCount(0);
  await page.getByLabel('Fills').selectOption({ index: 1 });
  await button(page, 'Add input').click();
  for (const i of [0, 1]) await page.getByLabel('Definition', { exact: true }).nth(i).selectOption({ index: 1 });
  // Two inputs of the same kind get different names.
  const names = await page.getByRole('group', { name: /^Input/ }).getByLabel('Name').evaluateAll(all => all.map(x => (x as HTMLInputElement).value));
  expect(new Set(names).size).toBe(2);
  await button(page, 'Create mapping').click();
  await expect(page.getByRole('tab', { selected: true })).toContainText('Two sources');
  await expect(page.locator('[data-column]')).toHaveCount(3);
  await expect(footer(page)).toContainText('0 errors');
  await expect(page.getByRole('tree', { name: 'Mappings' }).getByRole('treeitem', { name: /Two sources/ })).toBeVisible();
});

test('a whole project is made from an empty folder, without editing a file', async ({ page }) => {
  await open(page, []);
  await button(page, 'New integration').click();
  await page.getByLabel('Name', { exact: true }).fill('Orders');
  await page.getByLabel('Started by').fill('Shop');
  await button(page, 'Create integration').click();
  // A schema, put beside the integration, with one definition that has one field.
  await list(page, 'Schemas').click();
  await button(page, 'New schema').press('Enter');
  await page.keyboard.type('Order API');
  await expect(page.getByLabel('New file')).toHaveValue('orders/schemas/order-api.udm.json');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { selected: true })).toContainText('Order API');
  const front = page.locator('.document:not(.away)');
  await front.getByRole('button', { name: 'Add definition' }).click();
  await page.keyboard.type('Order');
  await page.keyboard.press('Enter');
  await front.getByRole('treeitem', { name: /^Order/ }).last().click();
  await front.getByRole('button', { name: 'Add field' }).click();
  await page.keyboard.type('number');
  await page.keyboard.press('Enter');
  await expect(front.getByRole('treeitem', { name: /^number/ })).toBeVisible();
  // Two systems pass the order on.
  await page.getByRole('tab', { name: /^Orders/ }).click();
  await front.getByRole('button', { name: /^Systems/ }).click();
  for (const name of ['API', 'Billing']) {
    await front.getByRole('button', { name: 'Add system' }).click();
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await expect(front.getByRole('treeitem', { name: new RegExp(`^${name}, not used`) })).toHaveAttribute('aria-selected', 'true');
    await panel(page).getByRole('button', { name: 'Add interface' }).click();
    await page.keyboard.type(`Send to ${name}`);
    await page.keyboard.press('Tab');
    await page.keyboard.type('REST');
    await page.keyboard.press('Enter');
    await button(page, 'Add request').click();
    await button(page, 'Add body').click();
    await select(page, 'Schema', /^Order$/)();
    await expect(panel(page)).toContainText('Order API 0.1');
  }
  await button(page, 'About this integration').click();
  for (const name of ['API', 'Billing']) {
    await panel(page).getByRole('button', { name: 'Add call' }).click();
    await select(page, 'Interface', `Send to ${name}`)();
    await button(page, 'Add this call').click();
    await expect(page.locator('.flow [data-call]')).toHaveCount(name === 'API' ? 1 : 2);
  }
  await panel(page).getByRole('button', { name: 'Request · Body' }).click();
  await panel(page).getByLabel('Filled by').selectOption('mapping');
  await button(page, 'New mapping').last().click();
  const form = page.getByRole('region', { name: 'New mapping' });
  await form.getByLabel('Name', { exact: true }).first().fill('Order to Billing');
  await form.getByLabel('Comes from').selectOption({ index: 1 });
  await button(page, 'Create mapping').click();
  await expect(footer(page)).toContainText('0 errors');
  await page.getByRole('button', { name: /^Save \d files/ }).click();
  await expect(footer(page)).toContainText('Saved');
  await button(page, 'Reload').click();
  await expect(footer(page)).toContainText('0 errors');
  const saved = JSON.parse((await inFolder(page, 'orders/integration.json'))!) as IntegrationDocument;
  expect(saved.schemas).toEqual([{ document: 'udm_order_api', version: '0.1', path: 'schemas/order-api.udm.json' }]);
  expect(saved.mappingFiles).toEqual([{ document: 'bmdl_order_to_billing', version: '0.1', path: 'mappings/order-to-billing.bmdl.json' }]);
});

test('every open integration has arrows of its own', async ({ page }) => {
  await open(page, [...CUSTOMER, { path: 'other/integration.json', text: JSON.stringify({ integrationVersion: '0.1', id: 'int_other', version: '0.1', name: 'Other', schemas: [], systems: [{ id: 'sys_a', name: 'A' }], flow: { startedBy: 'sys_a', calls: [] } }) }]);
  const all = page.getByRole('tree', { name: 'Integrations' });
  await all.getByRole('treeitem', { name: /^Other/ }).click();
  await all.getByRole('treeitem', { name: /^CRM/ }).click();
  await expect(page.locator('[data-line]')).toHaveCount(4);
  const [markers, used] = await page.evaluate(() => [[...document.querySelectorAll('.flow marker')].map(m => m.id), [...new Set([...document.querySelectorAll('[data-line]')].map(l => l.getAttribute('marker-end')))]]);
  expect(new Set(markers).size).toBe(2);
  expect(used).toEqual([`url(#${markers[1]})`]);
});

for (const colorScheme of ['light', 'dark'] as const) test(`no accessibility problems, ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await open(page, CUSTOMER);
  const scan = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(v => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
  await button(page, 'New integration').click();
  await button(page, 'Create integration').click();
  await scan();
  await list(page, 'Mappings').click();
  await button(page, 'New mapping').click();
  await button(page, 'Add input').click();
  await scan();
  await list(page, 'Schemas').click();
  await button(page, 'New schema').click();
  await scan();
});
