import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { Call, IntegrationDocument } from '../../src/domain/formats';
import { exampleFiles } from '../domain/examples';

const problems: string[] = [];
test.use({ viewport: { width: 1600, height: 860 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('pageerror', e => problems.push(String(e)));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
});
test.afterEach(() => expect(problems).toEqual([]));

const FILE = 'integration.json';
const from = (name: string) => exampleFiles().filter(f => f.path.startsWith(`bmdl-draft/${name}/`)).map(f => ({ path: f.path.slice(`bmdl-draft/${name}/`.length), text: f.text! }));
const CUSTOMER = from('customer-integration'), original = CUSTOMER.find(f => f.path === FILE)!.text;
const changed = (change: (d: IntegrationDocument, calls: Call[]) => void) => CUSTOMER.map(f => {
  if (f.path !== FILE) return f;
  const d = JSON.parse(f.text) as IntegrationDocument, all = (l: Call[]): Call[] => l.flatMap(c => [c, ...all(c.calls ?? [])]);
  change(d, all(d.flow.calls));
  return { ...f, text: JSON.stringify(d, null, 2) };
});
async function write(page: Page, files: { path: string; text: string }[]) {
  await page.evaluate(async all => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('int', { create: true });
    for (const f of all) {
      const steps = f.path.split('/'), name = steps.pop()!;
      let dir = root;
      for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: true });
      const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await out.write(f.text);
      await out.close();
    }
  }, files);
}
const saved = (page: Page) => page.evaluate(async p => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('int')).getFileHandle(p)).getFile()).text(), FILE);
async function open(page: Page, files = CUSTOMER) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('int') }));
  await page.goto('/');
  await write(page, files);
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem').click();
  await page.getByRole('navigation').getByRole('button', { name: 'Integrations' }).click();
}
const call = (page: Page, id: string) => page.locator(`[data-call="${id}"]`);
const panel = (page: Page) => page.getByRole('region', { name: 'Properties', exact: true });
const inventory = (page: Page) => page.getByRole('tree', { name: 'Systems' });
const row = (page: Page, name: string | RegExp) => inventory(page).getByRole('treeitem', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const systems = (page: Page) => page.getByRole('button', { name: /^Systems/ });
const level = (page: Page, name: string) => page.getByRole('radio', { name });

test('the overview shows the systems, their calls and what is open', async ({ page }) => {
  await open(page, from('invoice-integration'));
  await expect(page.locator('.flow h2')).toHaveText(['eShop', 'Experience API', 'Process API', 'CRM System API', 'CRM', 'Billing System API', 'Billing']);
  await expect(page.getByRole('region', { name: 'eShop', exact: true })).toContainText('Starts the integration');
  // All of it is in the name of the call, so that no line has to be seen.
  await expect(call(page, 'call_crm_sapi')).toHaveAccessibleName('Get customer REST · GET /customers/{customerId} called by Process API 1 part to finish');
  await expect(page.locator('[data-line]')).toHaveCount(6);
  await expect(page.locator('[data-column]')).toHaveCount(0);
});

test('a call leads to its interface, its caller and the calls made during it', async ({ page }) => {
  await open(page);
  await call(page, 'call_papi').click();
  await expect(call(page, 'call_papi')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page)).toContainText('Process API / called by Experience API');
  await expect(page.locator('path.strong')).toHaveCount(2);
  await panel(page).getByRole('region', { name: 'Calls made during it' }).getByRole('button', { name: 'Create customer' }).click();
  await expect(call(page, 'call_sapi')).toHaveAttribute('aria-pressed', 'true');
  await panel(page).getByRole('region', { name: 'Call', exact: true }).getByRole('button', { name: 'Show the interface' }).click();
  await expect(panel(page).getByLabel('Logical name')).toHaveValue('s.billingsys.customer');
  await expect(call(page, 'call_sapi')).toHaveClass(/uses/);
  await expect(panel(page)).toContainText('This interface cannot be removed: 1 call uses it.');
});

test('a system with an interface and its contract is added with the keyboard, saved and found again', async ({ page }) => {
  await open(page);
  await systems(page).press('Enter');
  await button(page, 'Add system').press('Enter');
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Give the system a name');
  await page.keyboard.type('Archive');
  await page.keyboard.press('Enter');
  await expect(row(page, /^Archive, not used/)).toHaveAttribute('aria-selected', 'true');
  await expect(systems(page)).toHaveText('Systems (1 not used)');
  // It takes no part in the flow, so it is not among the lanes.
  await expect(page.locator('.flow h2')).toHaveText(['CRM', 'Experience API', 'Process API', 'Billing System API', 'Billing']);
  await expect(panel(page).getByLabel('Name', { exact: true })).toBeFocused();

  await panel(page).getByRole('button', { name: 'Add interface' }).press('Enter');
  await page.keyboard.type('Store customer');
  await page.keyboard.press('Tab');
  await page.keyboard.type('JMS');
  await page.keyboard.press('Enter');
  await expect(row(page, /^Store customer, JMS · not used/)).toBeVisible();
  await expect(panel(page).getByLabel('Name', { exact: true })).toBeFocused();
  await expect(panel(page).getByLabel('Method')).toHaveCount(0);
  await panel(page).getByLabel('Destination address').fill('archive.customers');
  await page.keyboard.press('Enter');

  await button(page, 'Add message').press('Enter');
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Message');
  await button(page, 'Add payload').press('Enter');
  await expect(panel(page)).toContainText('No schema assigned yet');
  await expect(panel(page)).toContainText('Warning: No schema is assigned yet');
  await expect(page.locator('footer')).toContainText('0 errors');

  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  const before = JSON.parse(original) as IntegrationDocument, now = JSON.parse(await saved(page)) as IntegrationDocument;
  expect(now.systems.at(-1)).toEqual({ id: 'sys_archive', name: 'Archive', interfaces: [{ id: 'if_archive_store_customer', name: 'Store customer', protocol: 'JMS', address: 'archive.customers', messages: [{ kind: 'request', parts: [{ id: 'part_archive_store_customer_request_payload', kind: 'payload' }] }] }] });
  expect({ ...now, systems: now.systems.slice(0, -1) }).toEqual(before);
  await button(page, 'Reload').click();
  await expect(row(page, /^Store customer, JMS · not used/)).toBeVisible();
});

test('changes to a system and an interface are undone and redone; calls keep their references', async ({ page }) => {
  await open(page);
  await page.locator('.flow h2').getByRole('button', { name: 'Process API' }).click();
  const name = panel(page).getByLabel('Name', { exact: true });
  await name.fill('Customer API');
  await name.press('Enter');
  await expect(call(page, 'call_sapi')).toContainText('called by Customer API');
  await panel(page).getByRole('button', { name: 'Create customer', exact: true }).click();
  await panel(page).getByLabel('Method').selectOption('PUT');
  await expect(call(page, 'call_papi')).toContainText('REST · PUT');
  await expect(page.locator('footer')).toContainText('0 errors');
  await page.locator('.flow').focus();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(call(page, 'call_papi')).toContainText('REST · POST');
  await expect(page.locator('.flow h2')).toContainText(['Process API']);
  await expect(page.locator('footer')).toContainText('Saved');
  await page.keyboard.press('Control+y');
  await expect(page.locator('.flow h2')).toContainText(['Customer API']);
});

test('only what the flow does not use can be removed', async ({ page }) => {
  await open(page, changed(d => { d.systems.push({ id: 'sys_old', name: 'Old', interfaces: [{ id: 'if_old', name: 'Unused', messages: [] }] }); }));
  await systems(page).click();
  await row(page, /^CRM,/).click();
  await expect(panel(page)).toContainText('This system cannot be removed: it starts the integration.');
  await row(page, /^Billing,/).click();
  await expect(panel(page)).toContainText('This system cannot be removed: 1 call uses it.');
  await panel(page).getByRole('button', { name: '"Customer table" of Billing, called by Billing System API' }).click();
  await expect(call(page, 'call_billing')).toHaveAttribute('aria-pressed', 'true');
  await row(page, /^Old,/).click();
  await button(page, 'Remove this system and its 1 interface').click();
  await expect(row(page, /^Old,/)).toHaveCount(0);
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('CRM customer to Billing');
  await expect(panel(page).getByLabel('Name', { exact: true })).toBeFocused();
  await expect(systems(page)).toHaveText('Systems');
});

test('a contract keeps the words of its protocol', async ({ page }) => {
  await open(page);
  await systems(page).click();
  await row(page, /^Receive customer,/).click();
  await expect(panel(page).getByLabel('Destination address')).toHaveValue('');
  await expect(panel(page).getByRole('region', { name: 'Messages' }).locator('li')).toHaveText(['Message, Headers, Payload', 'Acknowledgement ACK, no content', 'Negative acknowledgement NACK, no content', 'Acknowledgement status, which answer came back']);
  await row(page, /^Customer table,/).click();
  await expect(panel(page).getByLabel('Address', { exact: true })).toBeVisible();
  await expect(panel(page).getByLabel('Method')).toHaveCount(0);
  await call(page, 'call_papi').click();
  await panel(page).getByRole('button', { name: 'Show the interface' }).click();
  await panel(page).getByRole('button', { name: 'Response 201' }).click();
  await panel(page).getByLabel('Status code').fill('202');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Response 202');
  await expect(button(page, 'Add path parameters')).toHaveCount(0);
});

test('two calls to one system are two cards in one lane, and two columns in the details', async ({ page }) => {
  await open(page, changed((_, calls) => { calls[1].calls!.push({ id: 'call_again', interface: 'if_s_customer' }); }));
  const lane = page.getByRole('region', { name: 'Billing System API', exact: true });
  await expect(lane.locator('.card')).toHaveCount(2);
  await expect(lane.locator('.card').nth(1)).toContainText('called by Process API (2)');
  await lane.locator('.card').nth(1).click();
  await button(page, 'Show in Details').click();
  await expect(level(page, 'Details')).toBeFocused();
  await expect(page.locator('[data-column="call_sapi"]')).toHaveCount(1);
  await expect(page.locator('[data-column="call_again"]')).toBeInViewport();
  // What is selected there is selected in the overview again.
  await page.locator('[data-column="call_billing"]').getByRole('treeitem').first().click();
  await level(page, 'Overview').check({ force: true });
  await expect(call(page, 'call_billing')).toHaveAttribute('aria-pressed', 'true');
});

test('no line passes a card, also with calls back to an earlier system', async ({ page }) => {
  await open(page, changed((_, calls) => {
    calls[1].calls!.push({ id: 'far', interface: 'if_billing' }, { id: 'near', interface: 'if_s_customer', calls: [{ id: 'back', interface: 'if_e_customer', calls: [{ id: 'on', interface: 'if_billing' }] }, { id: 'self', interface: 'if_s_customer' }] });
  }));
  await expect(page.locator('[data-line]')).toHaveCount(9);
  const crossed = await page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>('.flow .card')].map(c => c.getBoundingClientRect()), out: string[] = [];
    for (const l of document.querySelectorAll<SVGPathElement>('[data-line]')) {
      const m = l.getScreenCTM()!, n = l.getTotalLength();
      for (let d = 3; d < n - 3; d += 2) { const p = l.getPointAtLength(d).matrixTransform(m); if (cards.some(c => p.x > c.left + 1 && p.x < c.right - 1 && p.y > c.top + 1 && p.y < c.bottom - 1)) { out.push(l.dataset.line!); break; } }
    }
    return out;
  });
  expect(crossed).toEqual([]);
});

test('a part without a schema is a warning that leads to it, and both levels work', async ({ page }) => {
  await open(page, changed(d => { delete d.systems[2].interfaces![0].messages[0].parts![1].schema; }));
  await expect(page.locator('footer')).toContainText('0 errors');
  await level(page, 'Details').check({ force: true });
  await expect(page.locator('[data-column="call_papi"]').getByRole('treeitem', { name: /No schema yet/ })).toBeVisible();
  await page.locator('footer button').click();
  await page.getByRole('region', { name: 'Problems' }).getByRole('button', { name: /No schema is assigned yet/ }).click();
  await expect(level(page, 'Overview')).toBeChecked();
  await expect(row(page, /^Body/)).toHaveAttribute('aria-selected', 'true');
  await expect(panel(page)).toContainText('No schema assigned yet');
  // What fills a part is shown in the level that is open.
  const missing = page.getByRole('region', { name: 'Problems' }).getByRole('button', { name: /Headers has no mapping/ }).first();
  await missing.click();
  await expect(level(page, 'Overview')).toBeChecked();
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Request · Headers');
  await expect(filledBy(page)).toBeFocused();
  await level(page, 'Details').check({ force: true });
  await missing.click();
  await expect(level(page, 'Details')).toBeChecked();
  await expect(page.locator('[data-column] [aria-selected="true"]')).toBeVisible();
});

test('a wrong entry in the list of schemas is one error, and the rest is still checked', async ({ page }) => {
  await open(page, changed(d => { d.schemas[3].version = '9'; }));
  await expect(page.locator('footer')).toContainText('1 error');
  await expect(page.locator('footer')).toContainText('mapped');
  await expect(page.locator('.flow .card')).toHaveCount(5);
});

const invoice = () => from('invoice-integration');
/** Opens a message part of a call. */
async function openPart(page: Page, id: string, name: string) {
  await call(page, id).click();
  await panel(page).getByRole('region', { name: 'Message parts' }).getByRole('button', { name, exact: true }).click();
}
const fills = (d: IntegrationDocument, id: string) => { const all = (l: Call[]): Call[] => l.flatMap(c => [c, ...all(c.calls ?? [])]); return all(d.flow.calls).find(c => c.id === id)!; };

test('a mapping is assigned with an origin for each input, saved and found again', async ({ page }) => {
  await open(page, invoice().map(f => {
    if (f.path !== FILE) return f;
    const d = JSON.parse(f.text) as IntegrationDocument;
    delete fills(d, 'call_billing_sapi').fills;
    return { ...f, text: JSON.stringify(d, null, 2) };
  }));
  await openPart(page, 'call_billing_sapi', 'Request · Body');
  await expect(call(page, 'call_billing_sapi')).toHaveAttribute('aria-pressed', 'true');
  await expect(filledBy(page)).toHaveValue('');
  await filledBy(page).selectOption('mapping');
  await expect(panel(page)).toContainText('Nothing is changed before you complete this.');
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeDisabled();
  await panel(page).getByLabel('Mapping', { exact: true }).selectOption({ label: await panel(page).getByLabel('Mapping', { exact: true }).locator('option', { hasText: 'request, customer' }).first().innerText() });
  await expect(panel(page)).toContainText('Warning: ');
  const input = (name: string) => panel(page).getByLabel(`Input "${name}"`);
  await expect(input('request').locator('option:checked')).toHaveText('Not decided yet');
  await input('request').selectOption('call:call_papi/part_p_invoices_request');
  await input('customer').selectOption('call:call_crm_sapi/part_s_customer_response');
  await expect(panel(page).getByRole('button', { name: 'From CRM System API' })).toBeVisible();
  // What is made during this call is not there yet when its request is sent.
  await expect(input('customer').locator('option[value^="call:call_billing/"]')).toHaveCount(0);
  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  const now = JSON.parse(await saved(page)) as IntegrationDocument, was = JSON.parse(invoice().find(f => f.path === FILE)!.text) as IntegrationDocument;
  expect(fills(now, 'call_billing_sapi').fills).toEqual([fills(was, 'call_billing_sapi').fills![0]]);
  await button(page, 'Reload').click();
  await openPart(page, 'call_billing_sapi', 'Request · Body');
  await expect(input('customer')).toHaveValue('call:call_crm_sapi/part_s_customer_response');
  await panel(page).getByRole('button', { name: 'Show in Details' }).click();
  await expect(page.locator('[data-column="call_billing_sapi"] [aria-selected="true"]')).toBeVisible();
});

test('a part is passed on unchanged, left out with a reason, and undone', async ({ page }) => {
  await open(page);
  await openPart(page, 'call_papi', 'Request · Body');
  await filledBy(page).selectOption('unchanged');
  await panel(page).getByLabel('Comes from').selectOption({ index: 2 });
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeEnabled();
  await expect(filledBy(page)).toHaveValue('unchanged');
  await filledBy(page).selectOption('notMapped');
  await panel(page).getByLabel('Reason').fill('Billing fills this in');
  await panel(page).getByLabel('Reason').blur();
  await expect(filledBy(page)).toHaveValue('notMapped');
  await call(page, 'call_papi').click();
  await expect(panel(page).getByRole('region', { name: 'Message parts' })).toContainText('Not needed: Billing fills this in');
  await openPart(page, 'call_papi', 'Request · Body');
  await filledBy(page).selectOption('');
  await expect(question(page).getByRole('listitem')).toHaveText(['Will be removed: the reason "Billing fills this in"']);
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(filledBy(page)).toHaveValue('notMapped');
  await filledBy(page).selectOption('');
  await question(page).getByRole('button', { name: 'Remove it' }).click();
  await expect(filledBy(page)).toHaveValue('');
  await expect(page.locator('footer')).toContainText('Saved');
});

test('from a part to its mapping, and from the mapping back to the part', async ({ page }) => {
  await open(page, invoice());
  await openPart(page, 'call_billing_sapi', 'Request · Body');
  await panel(page).getByRole('button', { name: 'Open the mapping' }).click();
  const tab = page.getByRole('tab', { selected: true });
  await expect(tab).not.toContainText('CRM');
  await page.getByText('Used in 1 place').click();
  await page.getByRole('button', { name: /^Request · Body .*called by Process API/ }).click();
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Request · Body');
  await expect(level(page, 'Overview')).toBeChecked();
  // A field that is selected in the details leads to what fills its message part.
  await panel(page).getByRole('button', { name: 'Show in Details' }).click();
  await page.locator('[data-column="call_crm_sapi"]').getByRole('treeitem', { name: /^Path parameters/ }).click();
  await level(page, 'Overview').check({ force: true });
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Request · Path parameters');
});

const filledBy = (page: Page) => panel(page).getByLabel('Filled by');
const question = (page: Page) => page.getByRole('alertdialog', { name: 'Question' });

test('a call is added with the keyboard, saved, and removed again without a question', async ({ page }) => {
  await open(page);
  await call(page, 'call_papi').press('Enter');
  await panel(page).getByRole('button', { name: 'Add call' }).press('Enter');
  const form = page.getByRole('region', { name: 'New call' });
  await expect(form.getByLabel('Interface')).toBeFocused();
  await expect(form.getByLabel('Called by').locator('option:checked')).toContainText('Process API');
  await page.keyboard.press('Enter');
  await expect(form.getByRole('button', { name: 'Add this call' })).toBeVisible();
  await form.getByLabel('Interface').selectOption('sys_billing/if_billing');
  await form.getByRole('button', { name: 'Add this call' }).press('Enter');
  const added = call(page, 'call_billing_2');
  await expect(added).toHaveAttribute('aria-pressed', 'true');
  await expect(added).toContainText('called by Process API');
  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  const now = JSON.parse(await saved(page)) as IntegrationDocument;
  expect(now.flow.calls[0].calls![0].calls!.at(-1)).toEqual({ id: 'call_billing_2', interface: 'if_billing' });
  await button(page, 'Remove this call').click();
  await expect(question(page)).toHaveCount(0);
  await expect(added).toHaveCount(0);
  await expect(page.locator('footer')).not.toContainText('Saved');
  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  expect(await saved(page)).toBe(original);
});

test('removing a call first says what goes with it; Cancel changes nothing, and undo brings it back', async ({ page }) => {
  await open(page);
  await call(page, 'call_papi').click();
  const remove = button(page, 'Remove this call and the 2 calls made during it');
  await remove.click();
  await expect(question(page).getByRole('listitem')).toHaveText([/^Will be removed: "Create customer" of Billing System API/, /^Will be removed: "Customer table" of Billing.*with 1 assignment$/, /^Will have an error, and is not changed: Acknowledgement status/]);
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.flow [data-call]')).toHaveCount(4);
  await remove.click();
  await question(page).getByRole('button', { name: 'Remove 3 calls' }).click();
  await expect(page.locator('.flow [data-call]')).toHaveCount(1);
  await expect(call(page, 'call_eapi')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('footer')).toContainText('1 error');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.flow [data-call]')).toHaveCount(4);
  await expect(page.locator('footer')).toContainText('0 errors');
});

test('another interface asks about the assignments, and the choice goes back when cancelled', async ({ page }) => {
  await open(page);
  await call(page, 'call_billing').click();
  const choice = panel(page).getByLabel('Interface', { exact: true });
  await choice.selectOption('sys_sapi/if_s_customer');
  await expect(question(page).getByRole('listitem')).toHaveText([/^Will be removed: Request · Payload: filled by the mapping/]);
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(choice).toHaveValue('sys_billing/if_billing');
  await choice.selectOption('sys_sapi/if_s_customer');
  await question(page).getByRole('button', { name: 'Change the interface' }).click();
  await expect(page.getByRole('region', { name: 'Billing System API', exact: true }).locator('.card')).toHaveCount(2);
});

test('a call gets another caller, and another system starts the integration', async ({ page }) => {
  await open(page);
  await call(page, 'call_billing').click();
  await panel(page).getByLabel('Called by').selectOption('call:call_papi');
  const move = question(page).getByRole('button', { name: 'Change the caller' });
  if (await move.isVisible()) await move.click();
  await expect(call(page, 'call_billing')).toContainText('called by Process API');
  // Its own calls are not offered.
  await call(page, 'call_papi').click();
  await expect(panel(page).getByLabel('Called by').locator('option')).toHaveCount(2);
  await page.locator('.flow h2').getByRole('button', { name: 'CRM', exact: true }).click();
  await expect(panel(page).getByRole('region', { name: 'First calls' })).toContainText('Receive customer');
});

test('a part gets a schema from elsewhere in the project, which is added to the list', async ({ page }) => {
  const extra = from('invoice-integration').find(f => f.path.endsWith('crm-customers.udm.json'))!;
  await open(page, [...changed(d => { delete d.systems[2].interfaces![0].messages[0].parts![1].schema; }), { path: 'shared/crm.udm.json', text: extra.text }]);
  await systems(page).click();
  await call(page, 'call_papi').click();
  await panel(page).getByRole('button', { name: 'Show the interface' }).click();
  await panel(page).getByRole('button', { name: 'Request' }).click();
  await panel(page).getByRole('button', { name: 'Body' }).click();
  const choice = panel(page).getByLabel('Schema', { exact: true });
  await expect(choice.locator('option:checked')).toHaveText('No schema assigned yet');
  const value = await choice.locator('optgroup[label*="(not used here yet)"] option').first().getAttribute('value');
  await choice.selectOption(value!);
  await expect(page.locator('footer')).toContainText('0 errors');
  await expect(panel(page)).not.toContainText('No schema is assigned yet');
  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  expect((JSON.parse(await saved(page)) as IntegrationDocument).schemas.at(-1)).toEqual({ document: 'udm_crm', version: '0.1', path: 'shared/crm.udm.json' });
  await panel(page).getByRole('button', { name: 'Show the schema' }).click();
  await expect(page.getByRole('tab', { selected: true })).not.toHaveText(/CRM customer to Billing/);
});

for (const colorScheme of ['light', 'dark'] as const) test(`no accessibility problems, ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await open(page, changed(d => { delete d.systems[2].interfaces![0].messages[0].parts![1].schema; }));
  const scan = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(v => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
  await systems(page).click();
  await call(page, 'call_papi').click();
  await scan();
  await row(page, /^Create customer,/).first().click();
  await scan();
  await button(page, 'Add interface').click();
  await scan();
  await button(page, 'Cancel').click();
  await call(page, 'call_papi').click();
  await button(page, 'Add call').click();
  await scan();
  await button(page, 'Cancel').click();
  await call(page, 'call_papi').click();
  await button(page, 'Remove this call and the 2 calls made during it').click();
  await scan();
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await openPart(page, 'call_billing', 'Request · Payload');
  await scan();
  await panel(page).getByRole('button', { name: 'Open the mapping' }).click();
  await page.getByText('Used in 1 place').click();
  await scan();
});

test('the keyboard goes on where a link in the panel leads, also in another document', async ({ page }) => {
  await open(page);
  await call(page, 'call_billing').click();
  await panel(page).getByRole('button', { name: /^Request ·/ }).first().press('Enter');
  await expect(panel(page).getByLabel('Filled by')).toBeFocused();
  await panel(page).getByRole('button', { name: /Open the mapping/ }).press('Enter');
  await expect(page.getByRole('tab', { selected: true })).toBeFocused();
  await expect(page.getByRole('tab', { selected: true })).toContainText('Customer to table row');
});
