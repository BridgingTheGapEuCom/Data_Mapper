import { describe, expect, test } from 'vitest';
import type { Change, FileEdit } from '../../src/domain/change';
import { withText } from '../../src/domain/edit';
import type { IntegrationDocument } from '../../src/domain/formats';
import { assignmentKey, callKey, findingsOf, IntegrationModel, openWork, partsOf, type Of } from '../../src/domain/integration';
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

describe('changes to calls', () => {
  const callOf = (e: IntegrationEditor, id: string) => e.model.entity(callKey(id)) as Extract<ReturnType<IntegrationModel['entity']>, { kind: 'call' }>;
  const tree = (d: IntegrationDocument) => callsOf(d).map(c => `${c.caller?.id ?? 'start'}>${c.id}`);
  const asked = (c: Change) => done(c).question;

  test('a call is added to a caller or to the starting system, and removed again without a trace', () => {
    for (const caller of ['call_papi', 'call_billing', undefined]) {
      const e = editor(), c = done(e.addCall(caller ? callOf(e, caller) : undefined, 'sys_sapi/if_s_customer')), p = withText(examples, c.path, c.text);
      expect(c.select).toBe('call:call_s_customer');
      expect(tree(docOf(p))).toContain(`${caller ?? 'start'}>call_s_customer`);
      expect(difference(textOf(examples), c.text).gone).toEqual([]);
      const back = editor(p).removeCall(callOf(editor(p), 'call_s_customer'));
      expect(asked(back)).toBeUndefined();
      expect(done(back).text).toBe(textOf(examples));
    }
    expect(editor().addCall(undefined, '')).toHaveProperty('refused');
  });

  test('removing a call names what goes with it and what loses its source, and changes nothing else', () => {
    const e = editor(), c = e.removeCall(callOf(e, 'call_papi')), q = asked(c)!;
    expect(q.items).toEqual([
      'Will be removed: "Create customer" of Billing System API, called by Process API',
      'Will be removed: "Customer table" of Billing, called by Billing System API, with 1 assignment',
      'Will have an error, and is not changed: Acknowledgement status of "Receive customer" of Experience API, called by CRM',
    ]);
    expect(q.answer).toBe('Remove 3 calls');
    const before = docOf(examples), after = JSON.parse(done(c).text) as IntegrationDocument;
    delete before.flow.calls[0].calls;
    expect(after).toEqual(before);
  });

  test('another interface takes the assignments of this call away, and says so', () => {
    const e = editor(), c = e.setCallInterface(callOf(e, 'call_billing'), 'sys_sapi/if_s_customer');
    expect(asked(c)!.items).toEqual([expect.stringMatching(/^Will be removed: Request · Payload: filled by the mapping ".+"$/)]);
    const after = calls(JSON.parse(done(c).text) as IntegrationDocument).at(-1)!;
    expect(after).toEqual({ id: 'call_billing', interface: 'if_s_customer' });
    const papi = e.setCallInterface(callOf(e, 'call_papi'), 'sys_billing/if_billing');
    expect(asked(papi)!.items).toEqual(['Will be made by Billing: 1 call made during this one', expect.stringContaining('Will have an error, and is not changed: Acknowledgement status of "Receive customer"')]);
  });

  test('a call moves to another caller with everything in it', () => {
    const e = editor(examples, INVOICE), c = e.setCaller(callOf(e, 'call_billing_sapi'), callOf(e, 'call_crm_sapi')), d = JSON.parse(done(c).text) as IntegrationDocument;
    expect(tree(d)).toContain('call_crm_sapi>call_billing_sapi');
    expect(tree(d)).toContain('call_billing_sapi>call_billing');
    expect(tree(d)).toHaveLength(6);
    expect(calls(d).find(x => x.id === 'call_billing_sapi')).toEqual(calls(docOf(examples, INVOICE)).find(x => x.id === 'call_billing_sapi'));
    expect(asked(c)!.items!.every(i => i.startsWith('Will have an error, and is not changed: '))).toBe(true);
    // To an earlier place and to the start, where the positions in the file change.
    for (const to of ['call_eapi', undefined]) {
      const next = JSON.parse(done(e.setCaller(callOf(e, 'call_billing'), to ? callOf(e, to) : undefined)).text) as IntegrationDocument;
      expect(tree(next)).toContain(`${to ?? 'start'}>call_billing`);
      expect(tree(next)).toHaveLength(6);
      expect(calls(next).find(x => x.id === 'call_billing_sapi')).not.toHaveProperty('calls');
    }
  });

  test('a call is never made during itself', () => {
    const e = editor();
    expect(e.callersFor(callOf(e, 'call_papi')).map(c => c.id)).toEqual(['call_eapi']);
    expect(e.setCaller(callOf(e, 'call_papi'), callOf(e, 'call_billing'))).toHaveProperty('refused');
  });

  test('another system can start the integration', () => {
    const p = next(examples, editor().setStarter('sys_billing'));
    expect(difference(textOf(examples), textOf(p))).toEqual({ added: ['"startedBy": "sys_billing"'], gone: ['"startedBy": "sys_crm"'] });
    expect(overview(docOf(p)).lanes[0]).toMatchObject({ title: 'Billing', starts: true });
  });
});

describe('schemas of message parts', () => {
  const PART = 'sys_papi/if_p_customer/0/part_p_customer_request', part = (e: IntegrationEditor) => at<'part'>(e, PART);

  test('a part gets another definition of a listed schema, or none', () => {
    const e = editor(), path = e.schemaChoices().find(s => s.doc.id === 'udm_p_customer')!.path;
    const p = next(examples, e.setSchema(part(e), { path, definition: 'def_p_customer_header' }));
    expect(part(editor(p)).part.schema).toEqual({ document: 'udm_p_customer', definition: 'def_p_customer_header' });
    expect(docOf(p).schemas).toEqual(docOf(examples).schemas);
    const none = next(p, editor(p).setSchema(part(editor(p)), undefined));
    expect(part(editor(none)).part).not.toHaveProperty('schema');
    expect(check(none).filter(f => f.severity === 'error')).toEqual([]);
  });

  test('a schema from elsewhere in the project is added to the list, with its version and relative path', () => {
    const e = editor(), from = e.schemaChoices().find(s => s.doc.id === 'udm_crm')!;
    expect(from.listed).toBe(false);
    const p = next(examples, e.setSchema(part(e), { path: from.path, definition: from.doc.definitions.find(d => d.name)!.id }));
    expect(docOf(p).schemas.at(-1)).toEqual({ document: 'udm_crm', version: '0.1', path: '../invoice-integration/schemas/crm-customers.udm.json' });
    expect(difference(textOf(examples), textOf(p)).gone).toHaveLength(1);
    expect(check(p).filter(f => f.severity === 'error')).toEqual([]);
    expect(editor(p).schemaChoices().find(s => s.doc.id === 'udm_crm')!.listed).toBe(true);
  });

  test('every choice is a different schema document, once per listed one', () => {
    for (const path of [CUSTOMER, INVOICE]) {
      const all = editor(examples, path).schemaChoices(), listed = all.filter(s => s.listed);
      expect(listed.map(s => s.doc.id)).toEqual(docOf(examples, path).schemas.map(s => s.document));
      expect(all.filter(s => !s.listed).some(s => listed.some(l => l.doc.id === s.doc.id))).toBe(false);
    }
  });

  test('a wrong entry in the list says so, and is corrected by choosing a file', () => {
    const p = changed(d => { d.schemas[1].version = '9'; }), e = editor(p), entry = e.schemaList()[1];
    expect(entry.file).toBeUndefined();
    expect(entry.others.length).toBeGreaterThan(0);
    const right = entry.others.find(o => o.path.includes('customer-integration'))!;
    expect(docOf(next(p, e.setSchemaFile(1, right.path))).schemas).toEqual(docOf(examples).schemas);
  });

  test('another version applies to all parts, and what no longer fits is named', () => {
    const old = 'bmdl-draft/customer-integration/schemas/system-customers.udm.json', next2 = JSON.parse(examples.files.get(old)!.text!);
    next2.version = '0.2';
    const p = openProject([...exampleFiles(), { path: old.replace('.udm', '-2.udm'), text: JSON.stringify(next2) }]), e = editor(p), c = done(e.setSchemaFile(2, old.replace('.udm', '-2.udm')));
    expect(JSON.parse(c.text).schemas[2]).toEqual({ document: 'udm_s_customer', version: '0.2', path: 'schemas/system-customers-2.udm.json' });
    expect(c.question!.items).toEqual([expect.stringMatching(/^Will have an error, and is not changed: Request · Payload of "Customer table"/)]);
  });
});

describe('what fills a message part', () => {
  const part = (e: IntegrationEditor, call: string, id: string) => e.model.entity(assignmentKey({ call, part: id })) as Of<'assignment'>;
  const invoice = (p = examples) => editor(p, INVOICE), BODY = ['call_billing_sapi', 'part_s_invoice_request'] as const;
  const errors = (p: Project, path = INVOICE) => check(p, path).filter(f => f.severity === 'error').map(f => f.message);
  const callIn = (p: Project, id: string, path = INVOICE) => calls(docOf(p, path)).find(c => c.id === id)!;
  const INVOICES = 'bmdl-draft/invoice-integration/mappings/';

  test('exactly the origins that the checker accepts are offered', () => {
    for (const path of [CUSTOMER, INVOICE]) {
      const e = editor(examples, path), all = e.model.calls.flatMap(c => partsOf(c.face).map(p => ({ call: c.id, part: p.part.id })));
      for (const ref of all) {
        const mine = part(e, ref.call, ref.part), offered = new Set(e.model.origins(mine).map(o => o.key));
        for (const from of all) {
          const wrong = errors(next(examples, e.setUnchanged(mine, from)), path).some(m => m.includes('is not available here'));
          expect([ref, from, wrong]).toEqual([ref, from, !offered.has(assignmentKey(from))]);
        }
      }
    }
  }, 60000);

  test('every state is written, replaced and taken away without a trace', () => {
    const e = editor(), mine = part(e, 'call_papi', 'part_p_customer_request'), from = { call: 'call_eapi', part: 'part_e_customer_message' };
    const origin = e.model.origins(mine).find(o => o.ref.call === 'call_eapi')!.ref;
    const passed = next(examples, e.setUnchanged(mine, origin));
    expect(callIn(passed, 'call_papi', CUSTOMER).fills).toEqual([{ part: 'part_p_customer_request', unchanged: origin }]);
    expect(from.call).toBe(origin.call);
    const now = editor(passed), left = now.setOmitted(part(now, 'call_papi', 'part_p_customer_request'), ' Not used ');
    expect(done(left).question).toBeUndefined();
    const omitted = next(passed, left), call = callIn(omitted, 'call_papi', CUSTOMER);
    expect(call).not.toHaveProperty('fills');
    expect(call.notMapped).toEqual([{ part: 'part_p_customer_request', reason: 'Not used' }]);
    const last = editor(omitted), gone = last.clearAssignment(part(last, 'call_papi', 'part_p_customer_request'));
    expect(done(gone).question!.items).toEqual(['Will be removed: the reason "Not used"']);
    expect(done(gone).text).toBe(textOf(examples));
    expect(e.setOmitted(mine, '  ')).toHaveProperty('refused');
  });

  test('every named input gets its own origin, and one can stay open', () => {
    const e = invoice(), mine = part(e, ...BODY), now = e.assignmentOf(mine);
    expect(now).toMatchObject({ state: 'mapping', mapping: { id: 'map_invoice_body' } });
    const open = next(examples, e.setOrigin(mine, 'customer', undefined)), opened = invoice(open);
    expect(callIn(open, BODY[0]).fills![0].inputs).toEqual({ request: { call: 'call_papi', part: 'part_p_invoices_request' } });
    expect(errors(open)).toEqual([]);
    expect(findingsOf(part(opened, ...BODY), check(open, INVOICE)).map(f => f.message)).toContainEqual(expect.stringContaining('the origin of "customer" is not decided yet'));
    const back = next(open, opened.setOrigin(part(opened, ...BODY), 'customer', { call: 'call_crm_sapi', part: 'part_s_customer_response' }));
    expect(docOf(back, INVOICE)).toEqual(docOf(examples, INVOICE));
    let p = open;
    for (const name of ['request']) p = next(p, invoice(p).setOrigin(part(invoice(p), ...BODY), name, undefined));
    expect(callIn(p, BODY[0]).fills![0]).toEqual({ part: BODY[1], mapping: 'map_invoice_body' });
  });

  test('another mapping keeps the origins of the same inputs, and says what it does not keep', () => {
    const e = invoice(), file = e.mappingChoices().find(f => f.doc.mappings.some(m => m.id === 'map_customer_path'))!;
    const c = e.setMapping(part(e, ...BODY), { path: file.path, mapping: 'map_customer_path' });
    expect(done(c).question!.items).toEqual(['Will be removed: "customer" comes from Response 200 · Body of "Get customer" of CRM System API, called by Process API']);
    expect(callIn(next(examples, c), BODY[0]).fills![0]).toEqual({ part: BODY[1], mapping: 'map_customer_path', inputs: { request: { call: 'call_papi', part: 'part_p_invoices_request' } } });
    // The same mapping again changes nothing.
    expect(done(e.setMapping(part(e, ...BODY), { path: e.assignmentOf(part(e, ...BODY)).path!, mapping: 'map_invoice_body' })).text).toBe(textOf(examples, INVOICE));
  });

  test('a mapping file from elsewhere is added to the list, with its version and relative path', () => {
    const p = changed(d => { delete d.mappingFiles; for (const c of calls(d)) delete c.fills; }, INVOICE), e = invoice(p);
    expect(e.mappingChoices().every(f => !f.listed)).toBe(true);
    const file = e.mappingChoices().find(f => f.doc.mappings.some(m => m.id === 'map_invoice_body'))!, after = next(p, e.setMapping(part(e, ...BODY), { path: file.path, mapping: 'map_invoice_body' }));
    expect(docOf(after, INVOICE).mappingFiles).toEqual([{ document: file.doc.id, version: file.doc.version, path: file.path.replace('bmdl-draft/invoice-integration/', '') }]);
    expect(errors(after)).toEqual([]);
    expect(invoice(after).assignmentOf(part(invoice(after), ...BODY)).mapping?.id).toBe('map_invoice_body');
    expect(file.path.startsWith(INVOICES)).toBe(true);
  });

  test('two calls that would need each other are named before the change', () => {
    const e = invoice(), path = part(e, 'call_crm_sapi', 'part_s_customer_path'), c = e.setOrigin(path, 'request', { call: 'call_billing_sapi', part: 'part_s_invoice_created' });
    expect(done(c).question!.items).toEqual([expect.stringMatching(/^Will be an error: .*"Get customer" of CRM System API.* need each other's results/)]);
  });

  test('who reads a part, and where else a mapping is used', () => {
    const { model } = invoice();
    expect(model.readers({ call: 'call_papi', part: 'part_p_invoices_request' }).map(x => x.key)).toEqual(['call:call_crm_sapi/part_s_customer_path', 'call:call_billing_sapi/part_s_invoice_request']);
    expect(model.filledBy('map_invoice_body').map(x => x.key)).toEqual([assignmentKey({ call: BODY[0], part: BODY[1] })]);
  });

  test('an assignment to a part that does not exist can only be taken away', () => {
    const p = changed(d => { calls(d)[1].fills = [{ part: 'part_old', mapping: 'map_x' }]; }), e = editor(p), call = e.model.entity(callKey('call_papi')) as Of<'call'>;
    expect(e.strayParts(call.use)).toEqual(['part_old']);
    expect(docOf(next(p, e.clearStray(call, 'part_old')))).toEqual(docOf(examples));
  });

  test('an unknown mapping keeps its origins to be seen', () => {
    const p = changed(d => { calls(d).find(c => c.id === BODY[0])!.fills![0].mapping = 'map_gone'; }, INVOICE), e = invoice(p), now = e.assignmentOf(part(e, ...BODY));
    expect([now.state, now.mapping, Object.keys(now.fill!.inputs!)]).toEqual(['mapping', undefined, ['request', 'customer']]);
  });
});
