import type { Definition, UdmDocument } from '../formats';
import { changesSince, companionOf, elementsOf, importedState, placesIn, wordsOf, type Change, type Companion } from './companion';
import { merged, sound, type Ask, type Choices, type Read, type Twin } from './reread';
import { compareVersions, type Comparison, type Thing } from './versions';

// A newer file of a schema that was changed by hand. Three states are compared: what the old file said at its import,
// what UDM says now, and what the new file says. The merge is the one of "Read the original again". What is different:
// the same thing is found by its name and by what the architect has connected, and never by its place, because there are
// two files. And what the new file does not have any more goes without a question, unless it was changed by hand.
// Mappings stay on their version, so nothing is asked because of them.

export interface NewerVersion {
  asks: Ask[]; /** How many are not answered yet. */ open: number;
  definitions: Definition[]; /** From the IDs of the import of the new file to the ones that they get. */ ids: Map<string, string>;
  /** What is different in the schema. It is found by comparing the two states, not taken from the plan. */ difference: Comparison;
  /** The new file does not have them, and it is asked whether they stay. They can also be something else there. */ lost: Thing[];
  /** Changes by hand that are still changes, against the new file. */ kept: Change[];
  /** They are no changes any more: the new file says the same, or it was chosen. */ settled: Change[];
  /** Made by hand, and the new file has them too. */ twins: Twin[];
  /** The new file does not have them, and something that stays refers to them. */ stay: string[];
  /** A defect of the application. Then nothing can be imported. */ problem?: string;
}
/** "same" is what the architect has connected: from an ID of the schema to one of the import of the new file. */
export function newerVersion(doc: UdmDocument, companion: Companion, next: Pick<Read, 'definitions' | 'links'>, same: Record<string, string> = {}, choices: Choices = {}): NewerVersion {
  const was = changesSince(companion, doc).filter(c => !c.own), before = { definitions: importedState(companion, elementsOf(doc.definitions), doc.definitions, wordsOf(next.definitions)), links: placesIn(companion) };
  const { definitions, asks, ids, twins, kept: stay } = merged(doc, before, next, { has: () => false }, choices, { same, changed: new Set(was.map(c => c.id)) });
  const made = companionOf(doc, [], { links: next.links, definitions: next.definitions, import: companion.import }, ids), kept = changesSince(made, { ...doc, definitions }).filter(c => !c.own), there = new Set(kept.map(c => c.id));
  const now = new Set([...definitions.map(d => d.id), ...elementsOf(definitions).keys()]), stays = [...doc.definitions.map(d => d.id), ...elementsOf(doc.definitions).keys()].filter(id => now.has(id));
  const plain = compareVersions(doc.definitions, next.definitions, same), several = new Set(plain.unclear.map(t => t.id)), asked = new Set(asks.filter(a => a.why === 'gone').map(a => a.id));
  const difference = compareVersions(doc.definitions, definitions, Object.fromEntries(stays.map(id => [id, id])));
  return {
    lost: [...plain.unclear, ...plain.gone].filter(t => asked.has(t.id)),
    // Something can be gone because there are several with its name, and then it is said.
    difference: { ...difference, unclear: [...difference.unclear, ...difference.gone.filter(t => several.has(t.id))], gone: difference.gone.filter(t => !several.has(t.id)) },
    asks, open: asks.filter(a => !a.chosen).length, definitions, ids, kept, settled: was.filter(c => !there.has(c.id)), twins, stay,
    problem: sound(doc.definitions, definitions),
  };
}
