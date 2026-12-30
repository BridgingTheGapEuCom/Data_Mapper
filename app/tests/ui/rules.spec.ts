import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { BmdlDocument, Operation } from '../../src/domain/formats';
import { exampleFiles } from '../domain/examples';

const FILE = 'mapping.bmdl.json', ORDER = exampleFiles().filter(f => f.path.startsWith('bmdl-draft/order-to-invoice/')).map(f => ({ path: f.path.split('/').at(-1)!, text: f.text! })), original = ORDER.find(f => f.path === FILE)!.text;
const problems: string[] = [];
test.use({ viewport: { width: 1500, height: 860 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); }); });
test.afterEach(() => expect(problems).toEqual([]));

/** The invoice mapping, in which nothing fills the currency. */
async function start(page: Page) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('rules') }));
  await page.goto('/');
  await page.evaluate(async all => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('rules', { create: true });
    for (const f of all) { const out = await (await dir.getFileHandle(f.path, { create: true })).createWritable(); await out.write(f.text); await out.close(); }
  }, ORDER);
  await button(page, 'Open folder').click();
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.getByRole('treeitem', { name: /^Create Invoice: body/ }).click();
  await list.click();
  await page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
}
async function free(page: Page) {
  await start(page);
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Remove this mapping').click();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
}
const field = (page: Page, column: string, name: string) => page.locator(`[data-column="${column}"]`).getByRole('treeitem', { name: new RegExp(`^${name},`) });
const cell = (page: Page, name: string) => field(page, 'output', name).locator('.cell');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const card = (page: Page) => page.getByRole('dialog');
const box = (page: Page, name: string) => card(page).getByLabel(name, { exact: true });
const footer = (page: Page) => page.locator('footer');
const text = (page: Page) => page.evaluate(async p => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('rules')).getFileHandle(p)).getFile()).text(), FILE);
async function saved(page: Page, id: string) {
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  const all = (list: Operation[]): Operation[] => list.flatMap(o => [o, ...all(o.forEach?.operations ?? []), ...all(o.then ?? [])]);
  return (JSON.parse(await text(page)) as BmdlDocument).mappings.flatMap(m => all(m.operations)).find(o => o.id === id);
}

test('a fixed value is written with the keyboard, changed into a function, and undone', async ({ page }) => {
  await free(page);
  await expect(field(page, 'output', 'currency')).toBeFocused();
  await button(page, 'Write a rule').press('Enter');
  await expect(box(page, 'Filled with')).toBeFocused();
  // Nothing is written until all of it is there.
  await box(page, 'Filled with').selectOption('value');
  await button(page, 'Add rule').press('Enter');
  await expect(card(page).getByRole('alert')).toHaveText('Write the value');
  await box(page, 'Fixed value').fill('EUR');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'currency')).toHaveText('= "EUR"');
  await expect(field(page, 'output', 'currency')).toBeFocused();
  await expect(card(page)).toHaveCount(0);

  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await expect(box(page, 'Fixed value')).toHaveValue('EUR');
  await box(page, 'Filled with').selectOption('function');
  await box(page, 'Function').selectOption('default');
  await box(page, 'Value').fill('order curr');
  await page.keyboard.press('Enter');
  await expect(box(page, 'Value')).toHaveValue('order.currency');
  await box(page, 'Sort of fallback').selectOption('fixed');
  await box(page, 'Fallback').fill('EUR');
  await box(page, 'missing').check();
  await box(page, 'Description').fill('Old orders have none');
  await button(page, 'Change rule').click();
  await expect(cell(page, 'currency')).toHaveText('default(order.currency, "EUR") when missing');
  expect(await saved(page, 'op_currency')).toEqual({ id: 'op_currency', description: 'Old orders have none', transform: { function: 'default', inputs: { value: { from: 'order', path: ['el_order_currency'] }, fallback: { literal: 'EUR' } }, when: ['missing'], target: ['el_inv_currency'] } });
  await button(page, /^Undo changing rule for currency/).click();
  await expect(cell(page, 'currency')).toHaveText('= "EUR"');
});

test('a value is picked in the schema while the form waits', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Description').fill('kept');
  await button(page, 'Pick field in a schema').click();
  await expect(card(page)).toBeHidden();
  await expect(page.locator('.hint p')).toHaveText('Choose the field that is read');
  // A field that cannot be read is refused, and the choice goes on.
  await field(page, 'output', 'orderReference').click();
  await expect(page.locator('.hint p')).toContainText('has to come from an input');
  await field(page, 'input:order', 'currency').click();
  await expect(box(page, 'Field')).toHaveValue('order.currency');
  await expect(box(page, 'Description')).toHaveValue('kept');
  // Escape only ends picking.
  await button(page, 'Pick field in a schema').click();
  await page.keyboard.press('Escape');
  await expect(box(page, 'Field')).toHaveValue('order.currency');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('← order.currency');
});

test('the form closes without a change, and every rule of the example stays the same', async ({ page }) => {
  await start(page);
  for (const name of ['currency', 'orderReference']) {
    await cell(page, name).getByRole('button').click();
    await button(page, 'Change this rule').click();
    await button(page, 'Change rule').click();
    await expect(card(page)).toHaveCount(0);
  }
  await expect(button(page, /^Undo/)).toBeDisabled();
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Change this rule')).toBeVisible();
  expect(await text(page)).toBe(original);
});

test('a rule in words names its values, and a table translates', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('words');
  await box(page, 'Rule').fill('Use the currency of the country.');
  await button(page, 'Add value').click();
  await expect(box(page, 'Value 1')).toBeFocused();
  await box(page, 'Value 1').fill('order.currency');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(box(page, 'Its name')).toHaveValue('currency');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('“Use the currency of the country.”');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await box(page, 'Filled with').selectOption('function');
  await box(page, 'Function').selectOption('lookup');
  await box(page, 'Value').fill('order.currency');
  await page.keyboard.press('Enter');
  await box(page, 'Value 1 to translate').fill('E');
  await box(page, 'Translation 1').fill('EUR');
  await button(page, 'Add pair').click();
  await expect(box(page, 'Value 2 to translate')).toBeFocused();
  await button(page, 'Remove pair 2').click();
  await box(page, 'If nothing matches').selectOption('error');
  await button(page, 'Change rule').click();
  expect((await saved(page, 'op_currency'))!.transform).toEqual({ function: 'lookup', inputs: { value: { from: 'order', path: ['el_order_currency'] } }, table: { E: 'EUR' }, onNoMatch: 'error', target: ['el_inv_currency'] });
});

test('a field is left out with a reason, and filled again', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('omit');
  await box(page, 'Reason').fill('Billing knows it');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('left out: Billing knows it');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await box(page, 'Reason').fill('Fixed in Billing');
  await button(page, 'Change rule').click();
  await expect(cell(page, 'currency')).toHaveText('left out: Fixed in Billing');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'No longer leave it out').click();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
});

test('a warning is accepted with a reason, and that is taken back', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('function');
  await box(page, 'Function').selectOption('generate');
  await box(page, 'Generates').selectOption('randomNumber');
  await button(page, 'Add rule').click();
  await expect(page.locator('.hint p')).toContainText('Written, with a warning');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Accept…').click();
  await button(page, 'Accept warning').click();
  await expect(card(page).getByRole('alert')).toContainText('Write the reason');
  await card(page).getByLabel('Reason for accepting this warning').fill('Only for tests');
  await page.keyboard.press('Enter');
  await expect(card(page).locator('.notes')).toContainText('Only for tests');
  await button(page, 'No longer accept').click();
  await expect(button(page, 'Accept…')).toBeVisible();
});

const combo = async (page: Page, name: string, value: string) => { await box(page, name).fill(value); await page.keyboard.press('Enter'); };

test('a condition is written with a rule, gets other cases, and is changed and removed', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('value');
  await box(page, 'Fixed value').fill('EUR');
  await box(page, 'When').selectOption('new');
  await button(page, 'Add rule').click();
  await expect(card(page).getByRole('alert')).toHaveText('Choose the field that is tested');
  await combo(page, 'Field', 'order.currency');
  await box(page, 'Value').fill('E');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('if order.currency = "E" → "EUR"');
  // The other cases, from the card of the rule.
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Fill it in other cases').click();
  await box(page, 'Filled with').selectOption('value');
  await box(page, 'Fixed value').fill('USD');
  await button(page, 'Add rule').click();
  await expect(card(page).getByRole('alert')).toContainText('Choose when this rule applies');
  await box(page, 'When').selectOption({ label: 'if order.currency = "E": otherwise' });
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('if order.currency = "E" → "EUR"; else → "USD"');
  // A case between them, from the list of branches.
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Fill it in other cases').click();
  await box(page, 'Filled with').selectOption('value');
  await box(page, 'Fixed value').fill('GBP');
  await box(page, 'When').selectOption({ label: 'if order.currency = "E": otherwise when…' });
  await expect(card(page)).toContainText('then applies in fewer cases: currency');
  await box(page, 'Test').selectOption('notExists');
  await combo(page, 'Field', 'order.currency');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('if order.currency = "E" → "EUR"; else if order.currency does not exist → "GBP"; else → "USD"');
  // The tests are changed together, and a test becomes the first one of a group.
  await cell(page, 'currency').getByRole('button').click();
  await card(page).getByRole('listitem').first().getByRole('button').click();
  await button(page, 'Change the condition').click();
  await expect(box(page, 'Test').first()).toBeFocused();
  await box(page, 'Test').first().selectOption('or');
  await box(page, 'Test 2').selectOption('instruction');
  await box(page, 'In words').fill('The order is from Germany');
  await button(page, 'Change condition').click();
  await expect(cell(page, 'currency')).toContainText('if order.currency = "E" or "The order is from Germany" → "EUR"; else if');
  await expect(footer(page)).toContainText('0 errors');
  const op = await saved(page, 'op_currency_condition');
  expect(op).toMatchObject({ if: { or: [{ equals: [{ from: 'order' }, { literal: 'E' }] }, { instruction: 'The order is from Germany' }] }, elseIf: [{ then: [{ transform: { literal: 'GBP' } }] }], else: [{ transform: { literal: 'USD' } }] });
  // With several branches, the rules cannot stay without the condition.
  await cell(page, 'currency').getByRole('button').click();
  await card(page).getByRole('listitem').first().getByRole('button').click();
  await button(page, 'Remove the condition…').click();
  await expect(page.getByRole('alertdialog').getByRole('button', { name: /^Keep/ })).toHaveCount(0);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove the rules too' }).click();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
});

test('a rule that is there gets a condition with a picked field, and keeps its rule without it', async ({ page }) => {
  await start(page);
  await cell(page, 'currency').getByRole('button').click();
  const right = async () => { const b = (await card(page).boundingBox())!; return Math.round(b.x + b.width); }, before = await right();
  await button(page, 'Only when…').click();
  // The wider form does not cover the field.
  expect(await right()).toBe(before);
  await box(page, 'Test').selectOption('exists');
  await button(page, 'Pick field in a schema').click();
  await field(page, 'input:order', 'currency').click();
  await expect(box(page, 'Field')).toHaveValue('order.currency');
  await button(page, 'Add condition').click();
  await expect(cell(page, 'currency')).toHaveText('if order.currency exists → order.currency');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Remove the condition…').click();
  await page.getByRole('alertdialog').getByRole('button', { name: /^Keep/ }).click();
  await expect(cell(page, 'currency')).toHaveText('← order.currency');
});

/** The named values of the invoice mapping, after saving. */
async function savedValues(page: Page) {
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  return (JSON.parse(await text(page)) as BmdlDocument).mappings.find(m => m.id === 'map_invoice_body')!.let!;
}

test('a calculation reads a value from each item of a list, and says what is wrong with it', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('expression');
  await box(page, 'Calculation').fill('string(sum(quantity)');
  await button(page, 'Add value').click();
  await combo(page, 'Value 1', 'order.lines');
  await expect(box(page, 'Its name')).toHaveValue('lines');
  await combo(page, 'Of each item', 'quantity');
  await expect(box(page, 'Its name')).toHaveValue('quantity');
  await expect(box(page, 'Value 1')).toHaveValue('order.lines');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await button(page, 'Add rule').click();
  await expect(card(page).getByRole('alert')).toContainText('the text is not');
  await box(page, 'Calculation').fill('string(sum(quantities))');
  await button(page, 'Add rule').click();
  await expect(card(page).getByRole('alert')).toContainText('"quantities" is not an input');
  await box(page, 'Its name').fill('quantities');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('calculate string(sum(quantities))');
  // The same form shows it again, with the field picked in the schema this time.
  await cell(page, 'currency').getByRole('button').click();
  await expect(card(page)).toContainText('quantity of each');
  await button(page, 'Change this rule').click();
  await expect(box(page, 'Calculation')).toHaveValue('string(sum(quantities))');
  await button(page, 'Pick of each item in a schema').click();
  await field(page, 'input:order', 'sku').click();
  await expect(box(page, 'Its name')).toHaveValue('quantities');
  await box(page, 'Calculation').fill('string(count(quantities))');
  await button(page, 'Change rule').click();
  await expect(cell(page, 'currency')).toHaveText('calculate string(count(quantities))');
  const op = (await saved(page, 'op_currency'))!;
  expect(op.transform).toMatchObject({ expression: { language: 'feel', text: 'string(count(quantities))' }, inputs: { quantities: { from: 'order', path: ['el_order_lines'], collect: { path: ['el_line_sku'] } } } });
  expect((JSON.parse(await text(page)) as BmdlDocument).bmdlVersion).toBe('0.2');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 'currency')).toHaveText('calculate string(sum(quantities))');
});

test('a named value is made with a test on the items of a list, and a rule reads it', async ({ page }) => {
  await free(page);
  await button(page, 'Named values').click();
  await expect(card(page)).toHaveAccessibleName('Named values');
  await expect(card(page)).toContainText('Used by street, city, country');
  // What is used cannot be removed.
  await expect(button(page, 'Remove billingAddress')).toHaveCount(0);
  await button(page, 'New named value').first().click();
  await expect(box(page, 'Name')).toBeFocused();
  await box(page, 'Name').fill('shipping');
  await box(page, 'Function').selectOption('find');
  await expect(card(page)).toContainText('Choose the list first');
  await combo(page, 'List', 'customer.addresses');
  // The item gets a better name, and the test follows it.
  await button(page, 'Pick field in a schema').click();
  await field(page, 'input:customer', 'type').click();
  await expect(box(page, 'Field')).toHaveValue('entry.type');
  await box(page, 'One item is').fill('customer');
  await box(page, 'Name').click();
  await expect(card(page).getByRole('alert')).toContainText('already used');
  await box(page, 'One item is').fill('address');
  await box(page, 'Name').click();
  await expect(box(page, 'Field')).toHaveValue('address.type');
  await box(page, 'Value').fill('SHIPPING');
  await box(page, 'If nothing matches').selectOption('error');
  await box(page, 'If several match').selectOption('first');
  await button(page, 'Add named value').click();
  // The list stays open.
  await expect(card(page)).toHaveAccessibleName('Named values');
  await expect(card(page)).toContainText('Not used yet');
  expect((await savedValues(page)).at(-1)).toMatchObject({ name: 'shipping', function: 'find', as: 'address', where: { equals: [{ from: 'address' }, { literal: 'SHIPPING' }] }, onNoMatch: 'error', onMultiple: 'first' });
  await page.keyboard.press('Escape');
  await expect(button(page, 'Named values')).toBeFocused();
  await field(page, 'output', 'currency').click();
  await button(page, 'Write a rule').click();
  await combo(page, 'Field', 'shipping.countryCode');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toContainText('shipping.countryCode');
  await expect(footer(page)).toContainText('0 errors');
});

test('a named value gets a new name, is changed, cancelled and removed', async ({ page }) => {
  await start(page);
  await button(page, 'Named values').click();
  await button(page, 'Change billingAddress').click();
  await box(page, 'Name').fill('invoiceAddress');
  await button(page, 'Change named value').click();
  await expect(cell(page, 'street')).toContainText('invoiceAddress.street');
  await expect(footer(page)).toContainText('0 errors');
  // In the loop, its item can be read.
  await button(page, 'New named value').last().click();
  await button(page, 'Cancel').click();
  await expect(card(page)).toHaveAccessibleName('Named values');
  await button(page, 'New named value').last().click();
  await box(page, 'Name').fill('parts');
  await box(page, 'Function').selectOption('split');
  await combo(page, 'Value', 'line.sku');
  await button(page, 'Add named value').click();
  await expect(card(page).getByRole('alert')).toHaveText('Choose the separator');
  await box(page, 'Separator').fill('-');
  await button(page, 'Add named value').click();
  await expect(card(page)).toContainText('parts');
  await button(page, 'Remove parts').click();
  await expect(card(page)).not.toContainText('parts');
  expect((await savedValues(page)).map(l => l.name)).toEqual(['invoiceAddress']);
});

test('rows are made and grouped, and a loop goes over the groups', async ({ page }) => {
  await start(page);
  await cell(page, 'lines').getByRole('button').click();
  await button(page, /^Remove the loop/).click();
  await button(page, 'Named values').click();
  await button(page, 'New named value').first().click();
  await box(page, 'Name').fill('rows');
  await box(page, 'Function').selectOption('flatten');
  await combo(page, 'List 1', 'order.lines');
  // The item is named after its list, and can get another name.
  await expect(box(page, 'One item is')).toHaveValue('line');
  await button(page, 'Add list').click();
  await expect(box(page, 'List 2')).toBeFocused();
  await button(page, 'Add named value').click();
  await expect(card(page).getByRole('alert')).toHaveText('Choose each list');
  await button(page, 'Remove list 2').click();
  await button(page, 'Add named value').click();
  await expect(card(page)).toContainText('Each row of rows');
  await button(page, 'New named value').first().click();
  await box(page, 'Name').fill('bySku');
  await box(page, 'Function').selectOption('group');
  await expect(card(page)).toContainText('Choose the list first. Then add its keys');
  await combo(page, 'List', 'rows');
  await combo(page, 'Key 1', 'entry.line.sku');
  await expect(box(page, 'Its name')).toHaveValue('sku');
  await button(page, 'Add named value').click();
  await expect(card(page)).toContainText('Used by the value bySku');
  await page.keyboard.press('Escape');
  await field(page, 'output', 'lines').click();
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('loop');
  await combo(page, 'List', 'bySku');
  await box(page, 'One item is').fill('group');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'lines')).toContainText('for each bySku as group');
  await field(page, 'output', 'sku').click();
  await button(page, 'Write a rule').click();
  await combo(page, 'Field', 'group.sku');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'sku')).toContainText('group.sku');
  await expect(footer(page)).toContainText('0 errors');
  expect((await savedValues(page)).slice(1)).toMatchObject([{ name: 'rows', each: [{ as: 'line' }] }, { name: 'bySku', inputs: { items: { from: 'rows' } }, by: [{ name: 'sku', value: { from: 'entry.line' } }] }]);
});

test('the item of a loop gets a new name in its card', async ({ page }) => {
  await start(page);
  await cell(page, 'lines').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await expect(box(page, 'Filled with').locator('option')).toHaveText(['A loop over a list']);
  await box(page, 'One item is').fill('position');
  await button(page, 'Change rule').click();
  await expect(cell(page, 'lines')).toContainText('for each order.lines as position');
  await expect(cell(page, 'quantity')).toContainText('position.quantity');
  await expect(footer(page)).toContainText('0 errors');
});

test('several fields are copied: equal names are confirmed one by one, and one is left out', async ({ page }) => {
  await free(page);
  await cell(page, 'orderDate').getByRole('button').click();
  await button(page, 'Remove this mapping').click();
  await page.locator('[data-column="output"]').getByRole('treeitem', { name: /^Invoice\b/ }).first().click();
  await button(page, 'Fill several fields').click();
  await expect(card(page)).toHaveAccessibleName(/^New rule for the fields of/);
  await combo(page, 'From', 'order');
  await expect(card(page).getByRole('status')).toContainText('0 copied, 0 left out');
  await expect(card(page).getByRole('status')).toContainText('2 have a target with the same name');
  await button(page, 'Confirm orderDate to orderDate').click();
  await expect(button(page, 'Confirm currency to currency')).toBeFocused();
  await page.keyboard.press('Enter');
  await box(page, 'customerId').selectOption({ label: 'Leave out on purpose' });
  await expect(card(page).getByRole('status')).toContainText('2 copied, 1 left out, 2 not decided');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toContainText('order.currency');
  await expect(footer(page)).toContainText('0 errors');
  expect(await saved(page, 'op_fields')).toMatchObject({ map: { source: { from: 'order' }, fields: [{ source: ['el_order_date'] }, { source: ['el_order_currency'] }], exclude: ['el_order_customer_id'] } });
  // It opens again with what was decided.
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await expect(card(page).getByRole('status')).toContainText('2 copied, 1 left out, 2 not decided');
  await box(page, 'currency').selectOption('');
  await button(page, 'Change rule').click();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
});

test('an input is added, renamed and removed', async ({ page }) => {
  await start(page);
  await button(page, 'About this mapping').click();
  await expect(card(page)).toContainText('Used by the value price');
  await expect(button(page, 'Remove priceList')).toHaveCount(0);
  await button(page, 'Rename priceList').click();
  await expect(box(page, 'New name')).toBeFocused();
  await box(page, 'New name').fill('price');
  await button(page, 'Rename input').click();
  await expect(card(page).getByRole('alert')).toContainText('already used');
  await box(page, 'New name').fill('tariff');
  await button(page, 'Rename input').click();
  await expect(page.locator('[data-column="input:tariff"]')).toBeVisible();
  await expect(footer(page)).toContainText('0 errors');
  await button(page, 'New input').click();
  await box(page, 'Definition').selectOption({ label: 'Customer' });
  await expect(box(page, 'Input name')).toHaveValue('customer');
  await box(page, 'Input name').fill('payer');
  await button(page, 'Add input').click();
  await expect(page.locator('[data-column="input:payer"]')).toBeVisible();
  await button(page, 'Remove payer').click();
  await expect(page.locator('[data-column="input:payer"]')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-column="input:payer"]')).toBeVisible();
});

/** A mapping of the examples. */
async function example(page: Page, id: string) {
  await page.goto('/');
  await button(page, 'Open the examples').click();
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.locator(`[data-key$="${id}"]`).click();
  await list.click();
  await page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
}

test('an object is filled with another mapping of the file', async ({ page }) => {
  await example(page, 'map_dispatch_manifest');
  await cell(page, 'Consignee').getByRole('button').click();
  await button(page, 'Remove this mapping').click();
  await expect(cell(page, 'Consignee')).not.toContainText('use');
  await field(page, 'output', 'Consignee').click();
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption({ label: 'Another mapping' });
  await box(page, 'Mapping').selectOption({ label: 'Consignee' });
  await button(page, 'Add rule').click();
  await expect(card(page).getByRole('alert')).toHaveText('Choose what "address" reads');
  await combo(page, 'address', 'shipment.order.ShippingAddress');
  await button(page, 'Add rule').click();
  await expect(card(page)).toHaveCount(0);
  await expect(cell(page, 'Consignee')).toContainText('use "Consignee" (address: shipment.order.S');
  await expect(footer(page)).toContainText('0 errors');
});

test('a question names the integrations before the inputs of their mapping change', async ({ page }) => {
  await example(page, 'map_customer_path');
  const question = page.getByRole('alertdialog'), old = await page.locator('[data-column^="input:"]').first().getAttribute('data-column');
  await button(page, 'About this mapping').click();
  await button(page, `Rename ${old!.slice(6)}`).click();
  await box(page, 'New name').fill('renamed');
  await button(page, 'Rename input').click();
  await expect(question).toContainText('The new name is also written in the places that use the mapping');
  await expect(question.getByRole('listitem')).toHaveCount(1);
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(card(page).getByRole('alert')).toHaveText('Nothing was changed');
  await expect(page.locator(`[data-column="${old}"]`)).toBeVisible();
  await button(page, 'Rename input').click();
  await question.getByRole('button', { name: 'Rename it everywhere' }).click();
  await expect(page.locator('[data-column="input:renamed"]')).toBeVisible();
  await expect(footer(page)).toContainText('0 errors');
  // The mapping and the integration are one step.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(page.locator(`[data-column="${old}"]`)).toBeVisible();
  await expect(footer(page)).toContainText('0 errors');
});

test('the name, the description and the file of a mapping are changed in its card', async ({ page }) => {
  await start(page);
  await button(page, 'About this mapping').press('Enter');
  await box(page, 'Name').fill('Invoice');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { selected: true })).toContainText('Invoice');
  await box(page, 'Name').fill('');
  await page.keyboard.press('Enter');
  await expect(card(page).getByRole('alert')).toHaveText('A mapping needs a name');
  // What was refused stays until it is corrected or taken back.
  await expect(box(page, 'Name')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(box(page, 'Name')).toHaveValue('Invoice');
  await box(page, 'Description').fill('One invoice for each order');
  await box(page, 'File version').fill('0.2');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(button(page, 'About this mapping')).toBeFocused();
  await expect(page.locator('.bar .about').first()).toHaveText('One invoice for each order');
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  expect(JSON.parse(await text(page))).toMatchObject({ version: '0.2', mappings: expect.arrayContaining([expect.objectContaining({ id: 'map_invoice_body', name: 'Invoice', description: 'One invoice for each order' })]) });
});

test('a mapping follows its schema to a new version', async ({ page }) => {
  await start(page);
  const nav = page.getByRole('navigation').getByRole('button', { name: 'Schemas' }), order = JSON.parse(ORDER.find(f => f.path === 'eshop-order.udm.json')!.text) as { name: string }, question = page.getByRole('alertdialog');
  await nav.click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: order.name }).click();
  await nav.click();
  const version = page.locator('.document:not(.away) .properties').getByLabel('Version');
  await version.fill('0.2');
  await version.press('Enter');
  await question.getByRole('button', { name: 'Change the version' }).click();
  await page.getByRole('tab', { name: /Create Invoice: body/ }).click();
  await expect(footer(page)).not.toContainText('0 errors');
  await button(page, 'About this mapping').click();
  await expect(box(page, order.name).locator('option:checked')).toHaveText('0.1, not in the project');
  await box(page, order.name).selectOption({ label: '0.2' });
  await expect(footer(page)).toContainText('0 errors');
  await expect(card(page)).toContainText('0.2, the only version');
  await expect(page.locator('[data-column="input:order"]')).toBeVisible();
});

test('a mapping that is used is not removed, and leads to its uses', async ({ page }) => {
  await example(page, 'map_customer_path');
  await button(page, 'About this mapping').click();
  await expect(button(page, 'Remove this mapping')).toHaveCount(0);
  await card(page).locator('.foot').getByRole('button').first().click();
  await expect(page.getByRole('tab', { selected: true })).not.toContainText('path');
  await expect(page.locator('.document:not(.away)')).toContainText('Overview');
});

test('a mapping is removed after a question, and undo opens it again', async ({ page }) => {
  await start(page);
  const tab = page.getByRole('tab', { name: /Create Invoice: body/ }), question = page.getByRole('alertdialog');
  await button(page, 'About this mapping').click();
  await button(page, 'Remove this mapping').click();
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(card(page)).toBeVisible();
  await button(page, 'Remove this mapping').click();
  await question.getByRole('button', { name: 'Remove the mapping' }).click();
  await expect(tab).toHaveCount(0);
  // Nothing is open now, and the keyboard still has a place.
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(false);
  await page.keyboard.press('Control+z');
  await expect(tab).toBeVisible();
  await expect(footer(page)).toContainText('0 errors');
  await page.keyboard.press('Control+Shift+z');
  await expect(tab).toHaveCount(0);
  await page.locator('header').getByRole('button', { name: /^Undo removing mapping/ }).click();
  await expect(tab).toBeVisible();
});

/** The currency in two cases; the second one is the last change. */
async function twoCases(page: Page) {
  await start(page);
  await cell(page, 'orderDate').getByRole('button').click();
  await button(page, 'Remove this mapping').click();
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Only when…').click();
  await combo(page, 'Field', 'order.currency');
  await box(page, 'Value').fill('EUR');
  await button(page, 'Add condition').click();
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Fill it in other cases').click();
  await box(page, 'Filled with').selectOption('value');
  await box(page, 'Fixed value').fill('USD');
  await box(page, 'When').selectOption({ label: 'if order.currency = "EUR": otherwise when…' });
  await combo(page, 'Field', 'order.currency');
  await box(page, 'Value').fill('USD');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toContainText('else if order.currency = "USD"');
}

test('a rule is moved to another case in its own form', async ({ page }) => {
  await twoCases(page);
  await cell(page, 'currency').getByRole('button').click();
  await card(page).getByRole('listitem').nth(1).getByRole('button').click();
  await button(page, 'Change this rule').click();
  const when = box(page, 'When');
  await expect(when.locator('option:checked')).toHaveText('if order.currency = "EUR": otherwise if order.currency = "USD"');
  await expect(when.locator('option', { hasText: '(filled already)' })).toHaveCount(1);
  await expect(when.locator('option', { hasText: '(filled already)' })).toBeDisabled();
  await when.selectOption({ label: 'if order.currency = "EUR": otherwise' });
  await expect(card(page)).toContainText('The rule moves to this case.');
  await button(page, 'Change rule').click();
  // The case that is empty now stays, because it says when the last one applies.
  await expect(cell(page, 'currency')).toHaveText('if order.currency = "EUR" → order.currency; else if order.currency = "USD" → not filled; else → "USD"');
  await expect(field(page, 'output', 'currency')).toBeFocused();
  await expect(footer(page)).toContainText('0 errors');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 'currency')).toContainText('else if order.currency = "USD"');
});

test('the cases of a condition are put in another order with the keyboard, and one is removed', async ({ page }) => {
  await twoCases(page);
  const open = async () => { await cell(page, 'currency').getByRole('button').click(); await card(page).getByRole('listitem').first().getByRole('button').click(); await button(page, 'Change the condition').click(); };
  await open();
  await expect(card(page)).toContainText('The first case that is true applies.');
  await expect(button(page, 'Move earlier: order.currency = "EUR"')).toBeDisabled();
  await button(page, 'Move later: order.currency = "EUR"').press('Enter');
  // It cannot go further, so the other button has the focus.
  await expect(button(page, 'Move earlier: order.currency = "EUR"')).toBeFocused();
  await expect(card(page).getByRole('status')).toHaveText('Case 2 of 2');
  await button(page, 'Change condition').click();
  await expect(cell(page, 'currency')).toHaveText('if order.currency = "USD" → "USD"; else if order.currency = "EUR" → order.currency');
  await open();
  await button(page, 'Remove case: order.currency = "USD"').click();
  await expect(card(page).getByRole('button', { name: /^Remove case/ })).toHaveCount(0);
  await expect(box(page, 'Test')).toBeFocused();
  const question = page.getByRole('alertdialog');
  await button(page, 'Change condition').click();
  await expect(question.getByRole('listitem')).toHaveText(['currency: filled in fewer cases']);
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(card(page).getByRole('alert')).toHaveText('Nothing was changed');
  await button(page, 'Change condition').click();
  await question.getByRole('button', { name: 'Remove them' }).click();
  await expect(cell(page, 'currency')).toHaveText('if order.currency = "EUR" → order.currency');
  await expect(footer(page)).toContainText('0 errors');
});

test('the card of a rule leads to the loop around it, and back', async ({ page }) => {
  await start(page);
  await cell(page, 'sku').getByRole('button').click();
  const name = (await card(page).getAttribute('aria-label'))!;
  await button(page, 'Expand the card').click();
  await card(page).getByRole('button', { name: /^For each line in/ }).press('Enter');
  await expect(card(page)).not.toHaveAccessibleName(name);
  await expect(button(page, 'Change this rule')).toBeVisible();
  await button(page, 'Back to the rule inside').press('Enter');
  await expect(card(page)).toHaveAccessibleName(name);
  await expect(button(page, 'Back to the rule inside')).toHaveCount(0);
});

for (const colorScheme of ['light', 'dark'] as const) test(`the form with several cases can be read by everyone (${colorScheme})`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await twoCases(page);
  await cell(page, 'currency').getByRole('button').click();
  await card(page).getByRole('listitem').first().getByRole('button').click();
  await button(page, 'Change the condition').click();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
});

test('undo while a form is open never moves its rule into another case', async ({ page }) => {
  await twoCases(page);
  await field(page, 'output', 'orderDate').click();
  await button(page, 'Write a rule').click();
  await combo(page, 'Field', 'order.orderDate');
  await box(page, 'When').selectOption({ label: 'if order.currency = "EUR": otherwise if order.currency = "USD"' });
  await box(page, 'When').press('Control+z');
  await expect(cell(page, 'currency')).not.toContainText('USD');
  await expect(box(page, 'When').locator('option:checked')).toHaveText('A case that is not there any more');
  await button(page, 'Add rule').click();
  await expect(card(page).getByRole('alert')).toHaveText('This case is not there any more. Choose again when the rule applies');
  await expect(cell(page, 'orderDate')).toHaveText('not mapped');
  // Nothing has to be written again.
  await box(page, 'When').selectOption({ label: 'if order.currency = "EUR": otherwise' });
  await button(page, 'Add rule').click();
  await expect(cell(page, 'orderDate')).toContainText('else → order.orderDate');
});

test('undo while a condition is being changed is said, and nothing is written', async ({ page }) => {
  await twoCases(page);
  await cell(page, 'currency').getByRole('button').click();
  await card(page).getByRole('button', { name: /→ order\.currency$/ }).click();
  await button(page, 'Change the condition').click();
  await page.locator('header').getByRole('button', { name: /^Undo/ }).click();
  await button(page, 'Change condition').click();
  await expect(card(page).getByRole('alert')).toHaveText('This condition was changed after the form was opened. Cancel, and open it again');
});

test('a form with something in it is not discarded without a question', async ({ page }) => {
  await free(page);
  const question = page.getByRole('alertdialog');
  await button(page, 'Write a rule').click();
  // Nothing is lost here, so nothing is asked.
  await button(page, 'About this mapping').click();
  await expect(card(page)).toHaveAccessibleName('About this mapping');
  await page.keyboard.press('Escape');
  await field(page, 'output', 'currency').click();
  await button(page, 'Write a rule').click();
  await box(page, 'Description').fill('Agreed with billing');
  for (const other of [button(page, 'About this mapping'), button(page, 'Named values'), cell(page, 'orderDate').getByRole('button')]) {
    await other.click();
    await expect(question).toContainText('What you wrote in the open form is not in the file yet');
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(box(page, 'Description')).toHaveValue('Agreed with billing');
  }
  await cell(page, 'orderDate').getByRole('button').click();
  await question.getByRole('button', { name: 'Discard it' }).click();
  await expect(button(page, 'Change this rule')).toBeVisible();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
});

test('the form of another field starts empty', async ({ page }) => {
  await free(page);
  await cell(page, 'orderDate').getByRole('button').click();
  await button(page, 'Remove this mapping').click();
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('value');
  await field(page, 'output', 'currency').click();
  await button(page, 'Write a rule').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard it' }).click();
  await expect(card(page)).toHaveAccessibleName('New rule for currency');
  await expect(box(page, 'Filled with')).toHaveValue('copy');
});

for (const width of [1500, 1366, 1280, 1024, 640]) test(`the bar and the card fit in a window of ${width} px`, async ({ page }) => {
  await start(page);
  await page.setViewportSize({ width, height: width === 640 ? 430 : 768 });
  await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-column="output"]')!.scrollIntoView({ inline: 'end' }));
  const overlaps = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('.document:not(.away) .bar :is(button, summary, label, h1)')].filter(e => e.checkVisibility() && !e.closest('.layers')).map(e => ({ name: e.textContent!.trim(), r: e.getBoundingClientRect() }));
    const over = all.flatMap((a, i) => all.slice(i + 1).filter(b => Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1).map(b => `${a.name} / ${b.name}`));
    return [...over, ...all.filter(a => a.r.right > innerWidth + 1).map(a => `${a.name} is outside`)];
  });
  expect(await overlaps()).toEqual([]);
  const height = await page.locator('.document:not(.away) .bar').evaluate(e => e.clientHeight);
  await field(page, 'output', 'currency').click();
  expect(await overlaps()).toEqual([]);
  // The columns do not move when something is selected.
  if (width > 640) expect(await page.locator('.document:not(.away) .bar').evaluate(e => e.clientHeight)).toBe(height);
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  const r = (await card(page).boundingBox())!;
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(width);
});

for (const colorScheme of ['light', 'dark'] as const) test(`no accessibility problems, ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await free(page);
  await button(page, 'Write a rule').click();
  const scan = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(v => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
  await button(page, 'Add rule').click();
  await box(page, 'Field').click();
  await scan();
  await page.keyboard.press('Escape');
  await box(page, 'Filled with').selectOption('function');
  for (const f of ['concat', 'default', 'lookup', 'itemAt']) { await box(page, 'Function').selectOption(f); await scan(); }
  await box(page, 'Filled with').selectOption('words');
  await button(page, 'Add value').click();
  await scan();
  await box(page, 'When').selectOption('new');
  await box(page, 'Test').selectOption('and');
  await box(page, 'Test 2').selectOption('or');
  await button(page, 'Add test to test 2').click();
  await scan();
  await button(page, 'Cancel').click();
  await cell(page, 'orderReference').getByRole('button').click();
  await button(page, 'Only when…').click();
  await scan();
  await button(page, 'Cancel').click();
  await button(page, 'Named values').click();
  await scan();
  await button(page, 'Change billingAddress').click();
  await scan();
  await box(page, 'Function').selectOption('flatten');
  await button(page, 'Add list').click();
  await scan();
  await box(page, 'Function').selectOption('group');
  await combo(page, 'List', 'order.lines');
  await button(page, 'Add key').click();
  await scan();
  await button(page, 'Cancel').click();
  await page.keyboard.press('Escape');
  await cell(page, 'lines').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await scan();
  await button(page, 'Cancel').click();
  await page.keyboard.press('Escape');
  await cell(page, 'street').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await scan();
  await button(page, 'Cancel').click();
  await page.keyboard.press('Escape');
  await page.locator('[data-column="output"]').getByRole('treeitem', { name: /^Invoice\b/ }).first().click();
  await button(page, 'Fill several fields').click();
  await combo(page, 'From', 'order');
  await scan();
  await button(page, 'Cancel').click();
  await button(page, 'About this mapping').click();
  await button(page, 'New input').click();
  await scan();
});
