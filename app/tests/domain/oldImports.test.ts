import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { changesSince, companionText, readCompanion, type Companion } from '../../src/domain/convert/companion';
import { importSchema } from '../../src/domain/convert/convert';
import { validDecisions } from '../../src/domain/convert/decide';
import { updateOriginal } from '../../src/domain/convert/update';
import type { UdmDocument } from '../../src/domain/formats';
import { bytes, textOf } from './updating';

// Schemas that an earlier version of the application imported (5953d25), as their files were: with changes in UDM that
// are not exported yet, and with decisions. "exported" is what that version wrote. The reading got better since then,
// and none of this may be different because of it. The samples are never made again with a newer version.

interface Old { name: string; original: string; file: string; schema: UdmDocument; links: Companion; rows: [string, string][]; exported: string }
const all = JSON.parse(readFileSync(new URL('../samples/old-imports.json', import.meta.url), 'utf8')) as Old[];
const opened = (o: Old) => { const c = readCompanion(o.links, o.schema); if ('problem' in c) throw new Error(c.problem); return { doc: o.schema, companion: c, files: [{ path: o.schema.source!.main, bytes: bytes(o.original) }] }; };
const read = (o: Old, more: object = {}) => importSchema({ files: [{ path: o.file, bytes: bytes(o.original) }], main: o.file, used: [], ...more });
const rules = (all: UdmDocument['definitions']) => all.flatMap(d => 'object' in d.type ? d.type.object.composition ?? [] : []).length;

describe('a schema that was imported before the reading got better', () => {
  test('the samples are what they should be', async () => {
    expect(all.filter(o => o.links.decisions.length).length).toBeGreaterThan(3);
    for (const o of all) expect([o.name, rules(o.schema.definitions), rules((await read(o)).conversion.result!) > 0], o.name).toEqual([o.name, 0, true]);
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
    expect([rules(now.conversion.result!), rules(like.conversion.result!)]).toEqual([1, 0]);
    // For a schema that was imported now, it is the reading of now.
    expect(rules((await read(o, { like: now.conversion.result })).conversion.result!)).toBe(1);
  });
});
