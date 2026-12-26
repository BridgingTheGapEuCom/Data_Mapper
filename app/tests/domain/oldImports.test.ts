import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { changesSince, companionText, readCompanion, type Companion } from '../../src/domain/convert/companion';
import { importSchema } from '../../src/domain/convert/convert';
import { validDecisions } from '../../src/domain/convert/decide';
import { READING } from '../../src/domain/convert/jsonRead';
import { updateOriginal } from '../../src/domain/convert/update';
import type { UdmDocument } from '../../src/domain/formats';
import { bytes, textOf, Udm } from './updating';

// Schemas that earlier versions of the application imported, as their files were: with changes in UDM that are not
// exported yet, and with decisions. "exported" is what that version wrote. The reading got better since then, and none
// of this may be different because of it. The samples are never made again with a newer version.
// 1: before "one of several" was used for alternatives (5953d25). 2: before dynamic entries (d2cec61).
// 3: before values of several kinds, and before null in a list (c2f934c).
// 4: before formats, digits, exclusive limits, examples and the like (7d64e64).
// 5: before rules that depend on a value, and "at least one of" (7455201).

interface Old { name: string; original: string; file: string; schema: UdmDocument; links: Companion; rows: [string, string][]; exported: string }
const samples = (file: string) => JSON.parse(readFileSync(new URL(`../samples/${file}.json`, import.meta.url), 'utf8')) as Old[];
const GENERATIONS = [{ reading: 1, all: samples('old-imports') }, { reading: 2, all: samples('old-imports-2') }, { reading: 3, all: samples('old-imports-3') }, { reading: 4, all: samples('old-imports-4') }, { reading: 5, all: samples('old-imports-5') }];
const opened = (o: Old) => { const c = readCompanion(o.links, o.schema); if ('problem' in c) throw new Error(c.problem); return { doc: o.schema, companion: c, files: [{ path: o.schema.source!.main, bytes: bytes(o.original) }] }; };
const read = (o: Old, more: object = {}) => importSchema({ files: [{ path: o.file, bytes: bytes(o.original) }], main: o.file, used: [], ...more });
const objects = (all: UdmDocument['definitions']) => all.flatMap(d => 'object' in d.type ? [d.type.object] : []);
const rules = (all: UdmDocument['definitions']) => objects(all).flatMap(o => o.composition ?? []).length, free = (all: UdmDocument['definitions']) => objects(all).filter(o => o.entries).length;
const first = (u: Udm) => { const all = objects(u.all).flatMap(o => o.elements).filter(e => e.role === 'property'); return all.find(e => 'builtin' in e.type && e.type.builtin === 'string') ?? all[0]; };
const kinds = (all: UdmDocument['definitions']) => all.filter(d => 'union' in d.type || ('array' in d.type && d.type.array.nullableItems)).length;

const facts = (all: UdmDocument['definitions']) => all.filter(d => d.description !== undefined || d.constraints?.some(c => ['format', 'fractionDigits', 'exclusiveMinimum', 'exclusiveMaximum'].includes(c.kind)) || ('array' in d.type && d.type.array.uniqueItems)).length + objects(all).flatMap(o => o.elements).filter(e => e.examples || e.deprecated || e.access).length;

describe.each(GENERATIONS)('a schema that was imported with reading $reading', ({ reading, all }) => {
  test('the samples are what they should be', async () => {
    expect(all.filter(o => o.links.decisions.length).length).toBeGreaterThan(3);
    for (const o of all) {
      const now = (await read(o)).conversion.result!, was = o.schema.definitions;
      if (reading === 5) {
        expect([o.links.sourceVersion, o.links.import.reading, rules(was)], o.name).toEqual(['0.2', 5, 0]);
        expect(rules(now), o.name).toBeGreaterThan(0);
        continue;
      }
      if (reading === 4) {
        expect([o.links.sourceVersion, o.links.import.reading, o.schema.udmVersion, facts(was)], o.name).toEqual(['0.2', 4, '0.1', 0]);
        expect(facts(now), o.name).toBeGreaterThan(3);
        continue;
      }
      if (reading === 3) {
        // The number of UDM and the one of the reading have nothing to do with each other.
        expect([o.links.sourceVersion, o.links.import.reading, o.schema.udmVersion, kinds(was)], o.name).toEqual(['0.2', 3, free(was) ? '0.2' : '0.1', 0]);
        expect(kinds(now) + free(now), o.name).toBeGreaterThan(0);
        continue;
      }
      expect([o.links.sourceVersion, o.links.import.reading, o.schema.udmVersion, free(was)], o.name).toEqual(['0.1', undefined, '0.1', 0]);
      expect(reading === 1 ? rules(was) < rules(now) : rules(was) === rules(now) && (rules(now) || free(now)), o.name).toBeTruthy();
    }
  });
  test.each(all.map(o => [o.name, o] as const))('%s', async (_, o) => {
    const r = opened(o), kept = companionText(r.companion), answer = await updateOriginal(r);
    expect(answer.problem).toBeUndefined();
    expect(answer.rows.map(r => [r.state, r.text])).toEqual(o.rows);
    expect(textOf(answer.files![0].bytes)).toBe(o.exported);
    // Nothing that is read in another way now looks like a change of the architect, and no decision is lost.
    expect(changesSince(r.companion, r.doc)).toHaveLength(o.rows.length);
    expect(validDecisions(r.companion, r.doc)).toHaveLength(o.links.decisions.length);
    expect(companionText(r.companion)).toBe(kept);
  });
  test('it is compared with its original as it was read then', async () => {
    const o = all[0], now = await read(o), like = await read(o, { like: o.schema.definitions });
    expect([now.reading, like.reading]).toEqual([READING, reading]);
    expect([rules(like.conversion.result!), free(like.conversion.result!)]).toEqual([rules(o.schema.definitions), 0]);
    // For a schema that was imported now, it is the reading of now.
    expect((await read(o, { like: now.conversion.result })).reading).toBe(READING);
  });
  test.skipIf(reading > 2)('dynamic entries cannot be added to it, because its original is still read in the old way', async () => {
    const r = opened(all[0]), u = new Udm(r.doc), d = u.all.find(d => d.name && 'object' in d.type)!;
    u.object(d).entries = { id: 'el_e', key: { id: 'el_k', type: { builtin: 'string' } }, value: { id: 'el_v', type: { builtin: 'string' }, nullable: false } };
    const answer = await updateOriginal({ ...r, doc: u.doc });
    expect(answer.files).toBeUndefined();
    expect(answer.rows.map(r => [r.state, r.reasons[0]?.text])).toEqual([['unsupported', expect.stringMatching(/imported before dynamic entries were known/)]]);
  });
  test.skipIf(reading > 4)('nor can the small facts, but what was there before still can', async () => {
    const o = all.find(o => !o.rows.length)!;
    for (const change of [(u: Udm) => { u.all.find(d => d.name)!.description = 'New words'; }, (u: Udm) => { first(u).examples = ['x']; }, (u: Udm) => { first(u).deprecated = true; }, (u: Udm) => { first(u).access = 'readOnly'; }, (u: Udm) => u.limit2(first(u), 'format', 'x')]) {
      const r = opened(o), u = new Udm(r.doc);
      change(u);
      const answer = await updateOriginal({ ...r, doc: u.doc });
      expect(answer.files).toBeUndefined();
      expect(answer.rows.flatMap(r => r.reasons.map(x => x.text)).join()).toMatch(/imported before .* were known/);
    }
  });
  test('a rule that depends on a value cannot be added to it', async () => {
    const o = all.find(o => !o.rows.length)!, r = opened(o), u = new Udm(r.doc), d = u.all.find(d => 'object' in d.type && d.type.object.elements.length > 1 && !d.type.object.composition)!;
    const [by, e] = u.object(d).elements;
    u.object(d).composition = [{ kind: 'when', by: by.id, cases: [{ values: ['x'], required: [e.id] }] }];
    const answer = await updateOriginal({ ...r, doc: u.doc });
    expect(answer.files).toBeUndefined();
    expect(answer.rows.map(r => r.state)).toEqual(['unsupported']);
  });
  test.skipIf(reading > 3)('several kinds and null in a list cannot be added to it, for the same reason', async () => {
    const o = all.find(o => !o.rows.length && o.schema.definitions.some(d => 'object' in d.type && d.type.object.elements.some(e => 'builtin' in e.type && e.type.builtin === 'string')));
    if (!o) return;
    const r = opened(o), u = new Udm(r.doc), e = objects(u.all).flatMap(o => o.elements).find(e => 'builtin' in e.type && e.type.builtin === 'string')!;
    e.type = u.define({ type: { union: { kind: 'types', options: [{ id: 'opt_a', name: 'string', type: { builtin: 'string' } }, { id: 'opt_b', name: 'integer', type: { builtin: 'integer' } }] } } });
    const answer = await updateOriginal({ ...r, doc: u.doc });
    expect(answer.files).toBeUndefined();
    expect(answer.rows.flatMap(r => r.reasons.map(x => x.text)).join()).toMatch(/imported before values of several kinds were known/);
  });
});
