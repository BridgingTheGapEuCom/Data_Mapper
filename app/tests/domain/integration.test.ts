import { describe, expect, test } from 'vitest';
import type { Change, FileEdit } from '../../src/domain/change';
import { withText } from '../../src/domain/edit';
import type { IntegrationDocument } from '../../src/domain/formats';
import { callKey, findingsOf, IntegrationModel, openWork, type Of } from '../../src/domain/integration';
import { IntegrationEditor, messageKinds, partKinds } from '../../src/domain/integrationEdit';
import { checkUnit, openProject, type Project } from '../../src/domain/project';
import { callsOf, calledBy, columns, integrationWorkspace, overview } from '../../src/domain/workspace';
import { integrationRelations } from '../../src/domain/connections';
import { exampleFiles, frozenExamples } from './examples';

const examples = frozenExamples(), CUSTOMER = 'bmdl-draft/customer-integration/integration.json', INVOICE = 'bmdl-draft/invoice-integration/integration.json';
const textOf = (p: Project, path = CUSTOMER) => p.files.get(path)!.text!;
const docOf = (p: Project, path = CUSTOMER) => JSON.parse(textOf(p, path)) as IntegrationDocument;
const done = (c: Change): FileEdit => { if ('refused' in c) throw new Error(c.refused); return c.edit; };
const next = (p: Project, c: Change) => { const e = done(c); return withText(p, e.path, e.text); };
const editor = (p: Project = examples, path = CUSTOMER) => new IntegrationEditor(p, path);
const at = <K extends 'system' | 'interface' | 'message' | 'part'>(e: IntegrationEditor, key: string) => e.model.entity(key) as Of<K>;
const check = (p: Project, path = CUSTOMER) => checkUnit(p, p.units.find(u => u.integration?.path === path)!);
/** The examples with another integration file. */
function changed(change: (d: IntegrationDocument) => void, path = CUSTOMER) {
  const d = docOf(examples, path);
  change(d);
  return openProject(exampleFiles().map(f => f.path === path ? { ...f, text: JSON.stringify(d, null, 2) } : f));
}
const calls = (d: IntegrationDocument) => callsOf(d).map(c => c.call);
/** Lines that are new and lines that are gone. A comma at the end does not count. */
function difference(before: string, after: string) {
  const lines = (t: string) => t.split('\n').map(l => l.trim().replace(/,$/, '')), gone = lines(before), added: string[] = [];
  for (const l of lines(after)) { const i = gone.indexOf(l); if (i < 0) added.push(l); else gone.splice(i, 1); }
  return { added, gone };
}

describe('systems and calls', () => {
  test('the overview has a lane per system, from the one that starts, and a row for every further call', () => {
    const o = overview(docOf(examples, INVOICE));
    expect(o.lanes.map(l => l.title)).toEqual(['eShop', 'Experience API', 'Process API', 'CRM System API', 'CRM', 'Billing System API', 'Billing']);
    expect(o.lanes.map(l => l.starts)).toEqual([true, false, false, false, false, false, false]);
    expect(o.calls.map(c => [c.use.id, c.lane, c.row])).toEqual([['call_eapi', 1, 0], ['call_papi', 2, 0], ['call_crm_sapi', 3, 0], ['call_crm', 4, 0], ['call_billing_sapi', 5, 1], ['call_billing', 6, 1]]);
  });

  test('a system that is called twice is one lane, but two calls and two layers', () => {
    const p = changed(d => calls(d)[1].calls!.push({ id: 'call_again', interface: 'if_s_customer' })), d = docOf(p), o = overview(d);
    expect(o.lanes.filter(l => l.title === 'Billing System API').map(l => l.calls.map(c => [c.use.id, c.row]))).toEqual([[['call_sapi', 0], ['call_again', 1]]]);
    expect(callsOf(d).filter(c => c.face?.id === 'if_s_customer').map(calledBy)).toEqual(['called by Process API (1)', 'called by Process API (2)']);
    const w = integrationWorkspace(p, p.units.find(u => u.integration?.path === CUSTOMER)!, check(p));
    expect(w.layers.filter(l => l.system === 'sys_sapi').map(l => l.id)).toEqual(['call_sapi', 'call_again']);
  });

  test('no two calls are at the same place, and a call back gets a row of its own', () => {
    const o = overview(docOf(changed(d => { calls(d)[3].calls = [{ id: 'back', interface: 'if_e_customer', calls: [{ id: 'on', interface: 'if_p_customer' }] }, { id: 'self', interface: 'if_billing' }]; })));
    const places = o.calls.map(c => `${c.lane}/${c.row}`);
    expect(new Set(places).size).toBe(places.length);
    const back = o.calls.find(c => c.use.id === 'back')!, on = o.calls.find(c => c.use.id === 'on')!;
    expect([back.lane, back.row, on.lane, on.row]).toEqual([1, 1, 2, 1]);
    expect(o.calls.find(c => c.use.id === 'self')!.row).toBe(2);
    expect(o.rows).toBe(3);
  });

  test('an unfinished flow is still shown', () => {
    expect(overview(docOf(changed(d => { d.flow.calls = []; }))).lanes.map(l => l.title)).toEqual(['CRM']);
    expect(overview(docOf(changed(d => { d.flow.startedBy = 'gone'; calls(d)[3].interface = 'gone'; }))).lanes.map(l => l.title)).toEqual(['Unknown system gone', 'Experience API', 'Process API', 'Billing System API', 'Unknown system']);
  });

  test('the inventory also has what no call uses', () => {
    const p = changed(d => { d.systems.push({ id: 'sys_new', name: 'New', interfaces: [{ id: 'if_new', name: 'Empty', protocol: 'JMS', messages: [] }] }); }), m = new IntegrationModel(docOf(p)), all = m.inventory();
    expect(all.map(s => [s.label, s.detail])).toEqual([['CRM', 'starts'], ['Experience API', undefined], ['Process API', undefined], ['Billing System API', undefined], ['Billing', undefined], ['New', 'not used']]);
    expect(all.at(-1)!.children!().map(i => [i.label, i.detail])).toEqual([['Empty', 'JMS · not used']]);
    const face = all[1].children!()[0];
    expect(face.children!().map(x => [x.label, x.children?.().map(y => y.label)])).toEqual([['Message', ['Headers', 'Payload']], ['Acknowledgement ACK', undefined], ['Negative acknowledgement NACK', undefined], ['Acknowledgement status', undefined]]);
    // Every row can be found again.
    const keys = (n: typeof all): string[] => n.flatMap(x => [x.key, ...keys(x.children?.() ?? [])]);
    expect(keys(all).filter(k => !m.entity(k))).toEqual([]);
  });

  test('a call says in a few words what is open', () => {
    const doc = docOf(examples, INVOICE), m = new IntegrationModel(doc), f = check(examples, INVOICE), text = (id: string) => openWork(findingsOf(m.entity(callKey(id))!, f));
    expect(text('call_crm')).toBe('1 part to finish');
    expect(text('call_eapi')).toBe('');
  });
});

describe('a part without a schema', () => {
  for (const [what, change] of [
    ['a message part', (d: IntegrationDocument) => { delete d.systems[2].interfaces![0].messages[0].parts![1].schema; }],
    ['the status', (d: IntegrationDocument) => { delete d.systems[2].interfaces![0].status!.schema; }],
  ] as const) test(`${what} is a warning and does not stop the workspace`, () => {
    const p = changed(change), unit = p.units.find(u => u.integration?.path === CUSTOMER)!, f = check(p);
    expect(f.filter(x => x.severity === 'error')).toEqual([]);
    expect(f.filter(x => x.message.includes('no schema is assigned yet')).map(x => x.severity)).toEqual(['warning']);
    const all = columns(integrationWorkspace(p, unit, f), []);
    const rows = all.flatMap(c => c.roots.flatMap(n => [n, ...n.children?.() ?? []])), open = rows.filter(n => n.detail?.includes('No schema yet'));
    expect(open).toHaveLength(1);
    expect(open[0].children!()).toEqual([]);
    expect(() => integrationRelations(unit)).not.toThrow();
  });
});

describe('changes to systems and interfaces', () => {
  test('a system, an interface and its contract are added, and nothing else changes', () => {
    const before = textOf(examples);
    let p = next(examples, editor().addSystem('Data Warehouse'));
    p = next(p, editor(p).addInterface(at(editor(p), 'sys_data_warehouse'), 'Store event', 'JMS'));
    const IF = 'sys_data_warehouse/if_data_warehouse_store_event';
    p = next(p, editor(p).setInterface(at(editor(p), IF), 'address', 'events.store'));
    p = next(p, editor(p).addMessage(at(editor(p), IF), 'request'));
    p = next(p, editor(p).addPart(at(editor(p), `${IF}/0`), 'payload'));
    p = next(p, editor(p).addMessage(at(editor(p), IF), 'response'));
    p = next(p, editor(p).setMessage(at(editor(p), `${IF}/1`), 'status', 'ACK'));
    p = next(p, editor(p).addStatus(at(editor(p), IF)));
    expect(docOf(p).systems.at(-1)).toEqual({ id: 'sys_data_warehouse', name: 'Data Warehouse', interfaces: [{
      id: 'if_data_warehouse_store_event', name: 'Store event', protocol: 'JMS', address: 'events.store', status: { id: 'part_data_warehouse_store_event_status' },
      messages: [{ kind: 'request', parts: [{ id: 'part_data_warehouse_store_event_request_payload', kind: 'payload' }] }, { kind: 'response', status: 'ACK' }],
    }] });
    expect({ ...docOf(p), systems: docOf(p).systems.slice(0, -1) }).toEqual(docOf(examples));
    expect(difference(before, textOf(p)).gone).toEqual([]);
    const old = check(examples).map(f => f.message), now = check(p);
    expect(now.filter(f => !old.includes(f.message)).map(f => [f.severity, f.at.interface])).toEqual([['warning', 'if_data_warehouse_store_event'], ['warning', 'if_data_warehouse_store_event']]);
  });

  test('a new name keeps the ID and all references', () => {
    let p = next(examples, editor().setSystem(at(editor(), 'sys_papi'), 'Orders API'));
    p = next(p, editor(p).setInterface(at(editor(p), 'sys_papi/if_p_customer'), 'name', 'Register customer'));
    expect(difference(textOf(examples), textOf(p))).toEqual({ added: ['"name": "Orders API"', '"name": "Register customer"'], gone: ['"name": "Process API"', '"name": "Create customer"'] });
    expect(check(p).map(f => f.message)).toEqual(check(examples).map(f => f.message));
  });

  test('an empty value takes the property away; a name has to stay', () => {
    const e = editor(), face = at<'interface'>(e, 'sys_papi/if_p_customer');
    expect(docOf(next(examples, e.setInterface(face, 'address', ' '))).systems[2].interfaces![0]).not.toHaveProperty('address');
    expect(e.setInterface(face, 'name', ' ')).toHaveProperty('refused');
    expect(e.setSystem(at(e, 'sys_papi'), '')).toHaveProperty('refused');
    expect(e.addSystem(' ')).toHaveProperty('refused');
    expect(e.setDocument('version', '')).toHaveProperty('refused');
  });

  test('equal names get different IDs, in the whole project', () => {
    let p = next(examples, editor().addSystem('CRM'));
    p = next(p, editor(p).addSystem('CRM'));
    expect(docOf(p).systems.slice(-2).map(s => s.id)).toEqual(['sys_crm_2', 'sys_crm_3']);
  });

  test('what the flow uses cannot be removed, and it says where', () => {
    const e = editor(), why = (key: string) => { const r = e.removal(at(e, key)); return 'refused' in r ? [r.refused, ...r.calls.map(c => c.text)] : r.what; };
    expect(why('sys_crm')).toEqual(['This system cannot be removed: it starts the integration.']);
    expect(why('sys_papi')).toEqual(['This system cannot be removed: 1 call uses it.', '"Create customer" of Process API, called by Experience API']);
    expect(why('sys_billing/if_billing')).toEqual(['This interface cannot be removed: 1 call uses it.', '"Customer table" of Billing, called by Billing System API']);
    expect(why('sys_billing/if_billing/0/part_billing_request')).toEqual(['This part cannot be removed: the flow uses it in 1 place.', expect.stringMatching(/called by Billing System API: filled by the mapping ".+"/)]);
    expect(why('sys_sapi/if_s_customer/0')).toEqual(['This message cannot be removed: the flow uses it in 1 place.', expect.stringMatching(/read by the mapping ".+" as "customer"/)]);
    expect(why('sys_papi/if_p_customer/part_p_customer_status')).toEqual([expect.stringContaining('cannot be removed'), expect.stringContaining('as "status"')]);
    expect(why('sys_papi/if_p_customer/0/part_p_customer_header')).toBe('Remove this part');
  });

  test('adding and removing again leaves the file as it was', () => {
    for (const path of [CUSTOMER, INVOICE]) {
      let p = next(examples, editor(examples, path).addSystem('Audit'));
      p = next(p, editor(p, path).addInterface(at(editor(p, path), 'sys_audit'), 'Log', 'REST'));
      const r = editor(p, path).removal(at(editor(p, path), 'sys_audit'));
      expect(r).toMatchObject({ what: 'Remove this system and its 1 interface' });
      expect('edit' in r && r.edit.text).toBe(textOf(examples, path));
    }
  });

  test('messages and parts fit the protocol', () => {
    const e = editor(), jms = at<'interface'>(e, 'sys_eapi/if_e_customer').face, rest = at<'interface'>(e, 'sys_papi/if_p_customer').face;
    expect(messageKinds({ ...jms, messages: [] }).map(k => k.label)).toEqual(['Message', 'Reply or acknowledgement', 'Error reply or negative acknowledgement']);
    expect(messageKinds(rest).map(k => k.label)).toEqual(['Response', 'Error']);
    expect(partKinds(rest, rest.messages[0]).map(k => k.kind)).toEqual(['payload', 'headers', 'pathParameters', 'queryParameters']);
    expect(partKinds(rest, rest.messages[1]).map(k => k.kind)).toEqual(['payload', 'headers']);
    expect(partKinds(jms, jms.messages[0]).map(k => k.kind)).toEqual(['payload', 'headers']);
    expect(e.addMessage(at(e, 'sys_papi/if_p_customer'), 'request')).toHaveProperty('refused');
  });
});
