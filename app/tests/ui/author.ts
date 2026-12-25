import { expect, type Locator, type Page } from '@playwright/test';
import type { BmdlDocument, Condition, IntegrationDocument, Mapping, Operand, Operation } from '../../src/domain/formats';
import type { Project, ProjectFile } from '../../src/domain/project';
import { Schemas } from '../../src/domain/project';
import { conditionText } from '../../src/domain/describe';
import { messageKinds, partKinds } from '../../src/domain/integrationEdit';
import { inputLabels, operandText } from '../../src/domain/ruleEdit';
import { comparisons, isGroup } from '../../src/domain/tests';
import { family, messageLabel, partLabel, statusLabel } from '../../src/domain/workspace';

// Writes the integrations and mappings of the examples again, only with what an architect can see and use.

type Let = NonNullable<Mapping['let']>[number];
/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- the parameters of every function are read by their name */
type Any = any;
const FOLDER = 'scenario';

export async function openFolder(page: Page, files: Pick<ProjectFile, 'path' | 'text'>[]) {
  await page.addInitScript(name => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true }) }), FOLDER);
  await page.goto('/');
  await writeFiles(page, files);
  await button(page, 'Open folder').click();
}
export const writeFiles = (page: Page, files: Pick<ProjectFile, 'path' | 'text'>[]) => page.evaluate(async ([name, all]) => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
  for (const f of all) {
    const steps = f.path.split('/'), last = steps.pop()!;
    let dir = root;
    for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: true });
    const out = await (await dir.getFileHandle(last, { create: true })).createWritable();
    await out.write(f.text!);
    await out.close();
  }
}, [FOLDER, files] as const);
/** Every file in the folder, by its path. */
export const readFiles = (page: Page) => page.evaluate(async name => {
  const out: Record<string, string> = {};
  const visit = async (dir: FileSystemDirectoryHandle, path: string) => {
    for await (const [n, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (h.kind === 'directory') await visit(h as FileSystemDirectoryHandle, `${path}${n}/`);
      else out[path + n] = await (await (h as FileSystemFileHandle).getFile()).text();
    }
  };
  await visit(await (await navigator.storage.getDirectory()).getDirectoryHandle(name), '');
  return out;
}, FOLDER);

export const button = (at: Page | Locator, name: string | RegExp) => at.getByRole('button', { name, exact: typeof name === 'string' });
export const front = (page: Page) => page.locator('.document:not(.away)');
export const footer = (page: Page) => page.locator('footer');
export const panel = (page: Page) => front(page).getByRole('region', { name: 'Properties', exact: true });
const card = (page: Page) => page.getByRole('dialog');

// ---- mappings ----

export class Author {
  private readonly names: ReadonlyMap<string, string>;
  constructor(private readonly page: Page, private readonly mapping: Mapping, private readonly others: Mapping[], schemas: Schemas) { this.names = schemas.names(); }

  private box(name: string) { return card(this.page).getByLabel(name, { exact: true }).first(); }
  private text = (o: Operand) => operandText(o, this.names);

  private async literal(input: Locator, v: unknown) {
    if (await input.evaluate(e => e.tagName) === 'SELECT') await input.selectOption({ label: typeof v === 'string' ? v : JSON.stringify(v) });
    else await input.fill(typeof v === 'string' ? v : JSON.stringify(v));
  }
  /** A field is found by a part of its name and chosen from the list; a fixed value is typed. */
  private async operand(name: string, o: Operand, at: Locator = card(this.page)) {
    const input = at.getByLabel(name, { exact: true }).first(), sort = at.getByLabel(`Sort of ${name.toLowerCase()}`, { exact: true }).first();
    if (await sort.count()) await sort.selectOption('literal' in o ? 'fixed' : 'field');
    if ('literal' in o) return this.literal(input, o.literal);
    await input.fill(this.text(o));
    await at.getByRole('listbox', { name, exact: true }).getByRole('option').filter({ has: this.page.locator('span').getByText(this.text(o), { exact: true }) }).first().click();
  }
  private async test(c: Condition, at: Locator = card(this.page).locator('.test').first()): Promise<void> {
    const [[kind, args]] = Object.entries(c) as [string, Any][];
    await at.getByRole('combobox').first().selectOption(kind);
    if (isGroup(kind)) for (const [i, x] of (args as Condition[]).entries()) {
      if (i > 1) await at.getByRole('button', { name: /^Add test to/ }).last().click();
      await this.test(x, at.locator(':scope > .group > .item').nth(i).locator('.test').first());
    } else if (Object.hasOwn(comparisons, kind)) { await this.operand('Field', args[0], at); await this.operand('Value', args[1], at); }
    else if (kind === 'instruction') await at.getByLabel('In words').fill(args);
    else await this.operand('Field', args, at);
  }
  private async about(inputs: Record<string, Operand>, one = 'Value', add = 'Add value') {
    for (const [i, [name, o]] of Object.entries(inputs).entries()) {
      if (one === 'Value' || i) await button(card(this.page), add).click();
      await this.operand(`${one} ${i + 1}`, o);
      await card(this.page).getByLabel('Its name', { exact: true }).nth(i).fill(name);
    }
  }
  private async call(f: Any) {
    await this.box('Function').selectOption(f.function);
    for (const [name, value] of Object.entries((f.inputs ?? {}) as Record<string, Operand | Operand[]>)) {
      if (!Array.isArray(value)) await this.operand(inputLabels[name], value);
      else for (const [i, o] of value.entries()) {
        if (i > 1) await button(card(this.page), 'Add value').click();
        await this.operand(`${inputLabels[name]} ${i + 1}`, o);
      }
    }
    for (const [i, e] of ((f.each ?? []) as Any[]).entries()) {
      if (i) await button(card(this.page), 'Add list').click();
      await this.operand(`List ${i + 1}`, e.source);
      const line = card(this.page).locator('fieldset.line').nth(i);
      await line.getByLabel('One item is').fill(e.as);
      await line.getByLabel('One item is').press('Tab');
      if (e.keepEmpty) await line.getByLabel('Keep the row when this list is empty').check();
    }
    if (f.as) { await this.box('One item is').fill(f.as); await this.box('One item is').press('Tab'); }
    if (f.where) await this.test(f.where);
    if (f.by) await this.about(Object.fromEntries(f.by.map((b: Any) => [b.name, b.value])), 'Key', 'Add key');
    for (const [i, [from, to]] of Object.entries((f.table ?? {}) as Record<string, string>).entries()) {
      if (i) await button(card(this.page), 'Add pair').click();
      await this.box(`Value ${i + 1} to translate`).fill(from);
      await this.box(`Translation ${i + 1}`).fill(to);
    }
    if (f.pattern) await this.box('Pattern').fill(f.pattern);
    if (f.what) await this.box('Generates').selectOption(f.what);
    const cases: Record<string, RegExp> = { missing: /missing|not there/, null: /null/, emptyString: /an empty text/ };
    for (const c of (f.when ?? []) as string[]) await card(this.page).getByLabel(cases[c]).check();
    for (const [o, name] of Object.entries({ onNoMatch: 'If nothing matches', onInvalid: 'If it is invalid', onOutOfRange: 'If there is no such item', onMultiple: 'If several match' })) {
      if (f[o] === undefined) continue;
      await this.box(name).selectOption(typeof f[o] === 'string' ? f[o] : 'fixed');
      if (typeof f[o] !== 'string') await this.literal(this.box(`${name}: fixed value`), f[o].literal);
    }
  }
  private async send(name: string) {
    await button(card(this.page), name).click();
    // What the application answers says more than a button that is still there.
    await expect(card(this.page).getByRole('alert')).toHaveCount(0);
    await expect(button(card(this.page), name)).toHaveCount(0);
  }

  async all() {
    await this.page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
    await this.values(this.mapping.let);
    await this.walk(this.mapping.operations, []);
  }
  private async values(list: Let[] | undefined, row?: string) {
    if (!list?.length) return;
    if (!row) await button(front(this.page), 'Named values').click();
    for (const v of list as Any[]) {
      // The loop that was made last is the last one in the list.
      const groups = card(this.page).locator('section'), group = row ? groups.filter({ has: this.page.getByRole('heading', { name: new RegExp(`row of ${row}$`) }) }) : this.loop ? groups.last() : groups.first();
      await button(group, 'New named value').click();
      await this.box('Name').fill(v.name);
      await this.call(v);
      if (v.description) await this.box('Description').fill(v.description);
      await this.send('Add named value');
      if (v.let) await this.values(v.let, v.name);
    }
    if (!row) { await this.page.keyboard.press('Escape'); await expect(card(this.page)).toHaveCount(0); }
  }
  private loop = false;

  private async walk(list: Operation[], base: string[]) {
    for (const op of list) {
      if (!op.if) { await this.rule(op, base); continue; }
      const text = (c: Condition) => conditionText(c, this.names, this.text), first = `if ${text(op.if)}`;
      const branch = async (ops: Operation[], label: string, before?: Condition, starts = false) => { for (const [i, o] of ops.entries()) await this.rule(o, base, before && !i ? { test: before, label: starts ? undefined : `${first}: otherwise when…` } : { label }); };
      await branch(op.then ?? [], first, op.if, true);
      for (const b of op.elseIf ?? []) await branch(b.then, `${first}: otherwise if ${text(b.if)}`, b.if);
      await branch(op.else ?? [], `${first}: otherwise`);
      if (op.description) await this.describeCondition(op, base);
    }
  }
  private async describeCondition(op: Operation, base: string[]) {
    const inner = op.then![0];
    await this.cell([...base, ...(inner.map?.target ?? inner.transform!.target)]).getByRole('button').first().click();
    if (!await button(card(this.page), 'Change the condition').count()) await card(this.page).getByRole('listitem').first().getByRole('button').click();
    await button(card(this.page), 'Change the condition').click();
    await this.box('Description').fill(op.description!);
    await this.send('Change condition');
    await this.page.keyboard.press('Escape');
    await expect(card(this.page)).toHaveCount(0);
  }
  private row(path: string[]) { return front(this.page).locator(`[data-column="output"] [data-key="${['output', ...path].join('/')}"]`); }
  cell(path: string[]) { return this.row(path).locator('.cell'); }

  private async rule(op: Operation, base: string[], when?: { test?: Condition; label?: string }): Promise<void> {
    const t = (op.map ?? op.transform ?? op.forEach ?? op.use) as Any, target = [...base, ...(t.target ?? []) as string[]], kind = op.map ? op.map.fields ? 'fields' : 'copy' : op.forEach ? 'loop' : op.use ? 'use' : 'literal' in t ? 'value' : t.function ? 'function' : 'words';
    await this.row(target).locator('.name').click();
    const several = button(front(this.page), 'Fill several fields'), write = button(front(this.page), 'Write a rule');
    // The other cases of a field that is filled already are written from its card.
    if (when?.label && !await write.count()) { await this.cell(target).getByRole('button').first().click(); await button(card(this.page), 'Fill it in other cases').click(); }
    else await (await several.count() ? several : write).click();
    await this.box('Filled with').selectOption(kind);
    if (kind === 'copy') await this.operand('Field', op.map!.source);
    if (kind === 'value') await this.literal(this.box('Fixed value'), t.literal);
    if (kind === 'function') await this.call(t);
    if (kind === 'words') { await this.box('Rule').fill(t.instruction); await this.about(t.inputs ?? {}); }
    if (kind === 'loop') { await this.operand('List', t.source); await this.box('One item is').fill(t.as); }
    if (kind === 'use') {
      await this.box('Mapping').selectOption({ label: this.others.find(m => m.id === t.mapping)!.name! });
      for (const [name, o] of Object.entries(t.inputs as Record<string, Operand>)) await this.operand(name, o);
    }
    if (kind === 'fields') {
      await this.operand('From', t.source);
      const pick = (path: string[], value: string) => card(this.page).locator('.pairs li').filter({ has: this.page.locator('label').getByText(new RegExp(`^${this.names.get(path[0])}( |$)`)) }).getByRole('combobox').selectOption(value);
      for (const f of t.fields) await pick(f.source, f.target.join('/'));
      for (const x of t.exclude ?? []) await pick([x].flat(), '!');
    }
    if (when) {
      const box = this.box('When');
      if (when.label) await box.selectOption({ label: when.label }); else await box.selectOption('new');
      if (when.test) await this.test(when.test, card(this.page).locator('.test').last());
    }
    if (op.description) await this.box('Description').fill(op.description);
    await this.send('Add rule');
    if (await card(this.page).count()) { await this.page.keyboard.press('Escape'); await expect(card(this.page)).toHaveCount(0); }
    if (op.forEach) {
      const outer = this.loop;
      this.loop = true;
      await this.values(op.forEach.let);
      await this.walk(op.forEach.operations, target);
      this.loop = outer;
    }
  }
}

/** A new mapping in the list of mappings. */
export async function newMapping(page: Page, m: Mapping, file: string | undefined, pathOf: (document: string) => string) {
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  if (!await page.getByRole('tree', { name: 'Mappings' }).count() && !await button(page, 'New mapping').count()) await list.click();
  await button(page, 'New mapping').click();
  const form = page.getByRole('region', { name: 'New mapping' });
  await form.getByLabel('Name', { exact: true }).first().fill(m.name!);
  if (file) await form.getByLabel('File', { exact: true }).selectOption(file);
  await form.getByLabel('Fills').selectOption(`${pathOf(m.output.document)}#${m.output.definition}`);
  await inputs(form, m, i => `${pathOf(m.inputs[i].type.document)}#${m.inputs[i].type.definition}`, 'Definition');
  await button(form, 'Create mapping').click();
  await expect(form).toHaveCount(0);
}
async function inputs(form: Locator, m: Mapping, value: (i: number) => string, label: string) {
  for (const [i, input] of m.inputs.entries()) {
    if (i) await button(form, 'Add input').click();
    const group = form.getByRole('group', { name: `Input ${i + 1}`, exact: true });
    await group.getByLabel(label, { exact: true }).selectOption(value(i));
    await group.getByLabel('Name', { exact: true }).fill(input.name);
  }
}

// ---- integrations ----

/** Writes a whole integration with its mappings. The schemas are in the folder already, under "root". */
export async function writeIntegration(page: Page, doc: IntegrationDocument, mappings: BmdlDocument[], project: Project, root: string) {
  const parts = new Map<string, string>(), faces = new Map<string, string>(), calls = new Map<string, string>(), systems = new Map(doc.systems.map(s => [s.id, s.name]));
  const schema = (document: string) => `${root}/${doc.schemas.find(s => s.document === document)!.path}`;
  const property = async (name: string, value: string | undefined) => { if (value === undefined) return; const x = panel(page).getByLabel(name, { exact: true }).first(); if (await x.evaluate(e => e.tagName) === 'SELECT') await x.selectOption(value); else { await x.fill(value); await x.blur(); } };
  const row = (key: string) => front(page).locator(`.tree [data-key="${key}"]`), here = async () => (await front(page).locator('.tree [aria-selected="true"]').getAttribute('data-key'))!;
  const give = async (id: string, ref: { document: string; definition: string } | undefined) => { parts.set(id, (await here()).split('/').at(-1)!); if (ref) await property('Schema', `${schema(ref.document)}#${ref.definition}`); };

  await button(page, 'New integration').click();
  await page.getByLabel('Name', { exact: true }).fill(doc.name!);
  await page.getByLabel('Started by').fill(systems.get(doc.flow.startedBy)!);
  await page.getByLabel('Folder').fill(root);
  await button(page, 'Create integration').click();
  await property('Description', doc.description);
  const tree = button(front(page), /^Systems/);
  if (await tree.getAttribute('aria-expanded') !== 'true') await tree.click();
  for (const s of doc.systems) {
    if (s.id !== doc.flow.startedBy) { await button(front(page), 'Add system').click(); await page.getByLabel('Name', { exact: true }).fill(s.name); await button(page, 'Add this system').click(); }
    for (const face of s.interfaces ?? []) {
      const f = family(face.protocol);
      await button(panel(page), 'Add interface').click();
      await page.getByLabel('Name', { exact: true }).fill(face.name);
      await page.getByLabel('Protocol', { exact: true }).fill(face.protocol!);
      await button(page, 'Add this interface').click();
      await expect(panel(page).getByLabel('Logical name')).toBeVisible();
      const key = await here();
      faces.set(face.id, key);
      await property('Logical name', face.logicalName);
      await property('Method', face.method);
      await property(f === 'messaging' ? 'Destination address' : 'Address', face.address);
      const lower = (x: string) => /^[A-Z][a-z]/.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x;
      for (const m of face.messages) {
        await button(panel(page), `Add ${lower(messageKinds({ ...face, messages: [] }).find(k => k.kind === m.kind)!.label)}`).click();
        await expect(panel(page).getByRole('region', { name: 'Message', exact: true })).toBeVisible();
        const message = await here();
        await property(f === 'http' ? 'Status code' : 'Status', m.kind === 'request' ? undefined : m.status);
        await property('Description', m.description);
        for (const p of m.parts ?? []) {
          await button(panel(page), `Add ${lower(partKinds(face, m).find(k => k.kind === p.kind)!.label)}`).click();
          await expect(panel(page).getByLabel('Kind')).toHaveValue(p.kind!);
          await give(p.id, p.schema);
          await row(message).click();
        }
        await row(key).click();
      }
      if (face.status) { await button(panel(page), `Add ${lower(statusLabel[f])}`).click(); await expect(panel(page).getByLabel('Schema')).toBeVisible(); await give(face.status.id, face.status.schema); }
      await row(key.split('/')[0]).click();
    }
  }
  const all: IntegrationDocument['flow']['calls'] = [];
  const add = async (list: IntegrationDocument['flow']['calls'], caller?: string) => {
    for (const c of list) {
      await button(front(page), 'About this integration').click();
      await button(panel(page), 'Add call').click();
      const form = page.getByRole('region', { name: 'New call' });
      await form.getByLabel('Called by').selectOption(caller ? `call:${calls.get(caller)}` : '');
      await form.getByLabel('Interface').selectOption(faces.get(c.interface)!);
      await button(form, 'Add this call').click();
      const card = front(page).locator('[data-call][aria-pressed="true"]');
      await expect(card).toHaveCount(1);
      calls.set(c.id, (await card.getAttribute('data-call'))!);
      all.push(c);
      await add(c.calls ?? [], c.id);
    }
  };
  await add(doc.flow.calls);
  const interfaces = doc.systems.flatMap(s => s.interfaces ?? []), origin = (r: { call: string; part: string }) => `call:${calls.get(r.call)}/${parts.get(r.part)}`;
  const tab = page.getByRole('tab', { name: doc.name }), files = new Map<string, string>();
  for (const c of all) for (const fill of c.fills ?? []) {
    const face = interfaces.find(i => i.id === c.interface)!, f = family(face.protocol), m = face.messages.find(x => x.parts?.some(p => p.id === fill.part));
    await tab.click();
    await front(page).locator(`[data-call="${calls.get(c.id)}"]`).click();
    await button(panel(page), m ? `${messageLabel(m, f)} · ${partLabel(m.parts!.find(p => p.id === fill.part)!.kind!, f)}` : statusLabel[f]).click();
    await panel(page).getByLabel('Filled by').selectOption(fill.mapping ? 'mapping' : 'unchanged');
    if (fill.unchanged) { await panel(page).getByLabel('Comes from').selectOption(origin(fill.unchanged)); continue; }
    const file = mappings.find(d => d.mappings.some(x => x.id === fill.mapping))!, mapping = file.mappings.find(x => x.id === fill.mapping)!;
    await button(panel(page), 'New mapping').click();
    const form = page.getByRole('region', { name: 'New mapping' });
    await form.getByLabel('Name', { exact: true }).first().fill(mapping.name!);
    if (files.has(file.id)) await form.getByLabel('File', { exact: true }).selectOption(files.get(file.id)!); else files.set(file.id, await form.getByLabel('New file').inputValue());
    await inputs(form, mapping, i => origin(fill.inputs![mapping.inputs[i].name]), 'Comes from');
    await button(form, 'Create mapping').click();
    await button(panel(page), 'Open the mapping').click();
    await new Author(page, mapping, file.mappings, new Schemas(project, doc.schemas, root)).all();
  }
  await tab.click();
}

// ---- what is compared ----

const without = (x: unknown, drop: string[]): unknown => Array.isArray(x) ? x.map(y => without(y, drop)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => !drop.includes(k)).map(([k, v]) => [k, without(v, drop)])) : x;
/** Everything that a mapping says. IDs that the application makes itself are named after their place. */
export const saysOf = (m: Mapping, all: Mapping[]) => {
  const names = Object.fromEntries(all.map(x => [x.id, x.name]));
  const used = (x: unknown): unknown => Array.isArray(x) ? x.map(used) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'mapping' && typeof v === 'string' ? names[v] : used(v)])) : x;
  const { name, inputs: i, output, let: values, operations } = m;
  // The order in which fields are left out says nothing.
  const sorted = (x: unknown): unknown => Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'exclude' ? [...v as unknown[]].sort() : sorted(v)])) : x;
  return { name, inputs: i, output, let: values ?? [], operations: sorted(used(without(operations, ['id']))), schemas: m.schemas.map(s => `${s.document} ${s.version}`).sort() };
};
/** Everything that an integration says, with names in place of its IDs. */
export function saysOfIntegration(doc: IntegrationDocument, mappings: Mapping[]) {
  const names = new Map<string, string>(mappings.map(m => [m.id, m.name!]));
  for (const s of doc.systems) {
    names.set(s.id, s.name);
    for (const f of s.interfaces ?? []) {
      names.set(f.id, `${s.name}/${f.name}`);
      if (f.status) names.set(f.status.id, `${s.name}/${f.name}/status`);
      for (const m of f.messages) for (const p of m.parts ?? []) names.set(p.id, `${s.name}/${f.name}/${m.kind}/${p.kind}`);
    }
  }
  (function visit(calls: IntegrationDocument['flow']['calls'], path: string) { calls.forEach((c, i) => { names.set(c.id, `${path}${i}`); visit(c.calls ?? [], `${path}${i}.`); }); })(doc.flow.calls, 'call ');
  const change = (x: unknown): unknown => Array.isArray(x) ? x.map(change) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k !== 'definition' && k !== 'document' && typeof v === 'string' && names.has(v) ? names.get(v) : change(v)])) : x;
  return change({ name: doc.name, description: doc.description, systems: doc.systems, flow: doc.flow, schemas: [...doc.schemas].sort((a, b) => a.document.localeCompare(b.document)) });
}
