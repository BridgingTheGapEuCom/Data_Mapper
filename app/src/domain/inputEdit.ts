import type { JSONPath } from 'jsonc-parser';
import { listed, refuse, Refusal, type Change, type FileEdit } from './change';
import { refTo, type Typed } from './create';
import { describe as describeCall } from './integrationEdit';
import { IntegrationModel } from './integration';
import { withText, type Found } from './edit';
import type { BmdlDocument, Call, Mapping, Operation, PartRef, UdmDocument } from './formats';
import { append, cut, put, rekey } from './json';
import { checkUnit, fileName, folderOf, mappingsOf, Schemas, type Project } from './project';
import { givenAt, readersOf, renamed } from './readers';
import { goodName } from './ruleEdit';
import { usesOf } from './valueEdit';

// The inputs of a mapping that is there. Integrations say where each input comes from, and other mappings of the file say
// it when they reuse this one. A change of an input is made there too, or is said before it is made.

export interface InputInfo { name: string; /** The definition that it is. */ type: string; uses: string[] }
export interface Bound { path: string; at: JSONPath; /** Set when it says where any input comes from. */ inputs?: Record<string, unknown>; label: string; /** The message part of an integration, or the mapping that reuses it. */ part?: PartRef; mapping?: string }

export function find(project: Project, path: string, id: string): { found: Found; at: JSONPath } | undefined {
  const found = project.units.flatMap(mappingsOf).find(m => m.path === path && m.mapping.id === id);
  return found && { found, at: ['mappings', found.doc.mappings.indexOf(found.mapping)] };
}
/** Everything that fills a part with this mapping, or reuses it. */
export function boundIn(project: Project, path: string, id: string, doc: BmdlDocument): Bound[] {
  const out = new Map<string, Bound>(), add = (b: Bound) => out.set(`${b.path}#${givenAt(b.at)}`, b);
  for (const u of project.units) {
    if (!u.integration || !u.mappingFiles.some(f => f.path === path)) continue;
    const { path: file, doc: integration } = u.integration, model = new IntegrationModel(integration), parts = model.filledBy(id);
    (function visit(calls: Call[], at: JSONPath) {
      for (const [i, c] of calls.entries()) {
        for (const [n, f] of (c.fills ?? []).entries()) if (f.mapping === id) {
          const e = parts.find(p => p.use.id === c.id && p.part.id === f.part);
          add({ path: file, at: [...at, i, 'fills', n], inputs: f.inputs, label: `${integration.name ?? fileName(file)}: ${e ? `${model.title(e)}, ${describeCall(e.use)}` : f.part}`, part: { call: c.id, part: f.part } });
        }
        visit(c.calls ?? [], [...at, i, 'calls']);
      }
    })(integration.flow.calls, ['flow', 'calls']);
  }
  const visit = (m: Mapping, list: Operation[] | undefined, at: JSONPath): void => (list ?? []).forEach((op, i) => {
    const here = [...at, i];
    if (op.use?.mapping === id) add({ path, at: [...here, 'use'], inputs: op.use.inputs, label: `The mapping "${m.name ?? m.id}", which reuses it`, mapping: m.id });
    visit(m, op.forEach?.operations, [...here, 'forEach', 'operations']);
    visit(m, op.then, [...here, 'then']);
    op.elseIf?.forEach((b, n) => visit(m, b.then, [...here, 'elseIf', n, 'then']));
    visit(m, op.else, [...here, 'else']);
  });
  doc.mappings.forEach((m, i) => visit(m, m.operations, ['mappings', i, 'operations']));
  return [...out.values()];
}

export function inputsOf(project: Project, path: string, id: string): InputInfo[] {
  const f = find(project, path, id);
  if (!f) return [];
  const { found, at } = f, schemas = new Schemas(project, found.mapping.schemas, folderOf(path)), names = schemas.names(), readers = readersOf(found.mapping, at);
  return found.mapping.inputs.map((x, i) => ({ name: x.name, type: `${schemas.definition(x.type.definition)?.name ?? x.type.definition}${x.required === false ? ', can be missing' : ''}`, uses: usesOf(found, givenAt([...at, 'inputs', i]), readers, names) }));
}

/** The files of a change while it is being made. */
class Files {
  readonly texts = new Map<string, string>();
  constructor(readonly project: Project) {}
  change(path: string, by: (text: string) => string) { this.texts.set(path, by(this.texts.get(path) ?? this.project.files.get(path)!.text!)); }
  edit(path: string, id: string, label: string, question?: FileEdit['question']): Change {
    let next = this.project;
    for (const [p, text] of this.texts) next = withText(next, p, text);
    const all = (p: Project) => p.units.filter(u => u.mappingFiles.some(f => f.path === path)).flatMap(u => checkUnit(p, u)), known = new Set(all(this.project).map(f => f.message));
    // That an input has no origin yet is said in the question. A name that is used twice cannot be written.
    const wrong = all(next).find(f => f.severity === 'error' && !known.has(f.message) && f.message.includes('is already used here'));
    if (wrong) return { refused: `${/the name "[^"]*"/.exec(wrong.message)?.[0].replace('the', 'The') ?? 'The name'} is already used in this mapping` };
    return { edit: { path, text: this.texts.get(path)!, label, select: id, also: [...this.texts].filter(([p]) => p !== path).map(([p, text]) => ({ path: p, text })), question } };
  }
}
function attempt(make: () => Change): Change {
  try { return make(); } catch (e) { if (e instanceof Refusal) return { refused: e.message }; throw e; }
}
const gone = { refused: 'This mapping or input is not there any more' };
const ask = (bound: Bound[], text: string, answer: string): FileEdit['question'] => bound.length ? { text, items: bound.map(b => b.label), answer } : undefined;

export function addInput(project: Project, path: string, id: string, input: { name: string; type?: Typed }): Change {
  return attempt(() => {
    const f = find(project, path, id), name = goodName(input.name), s = project.schemas.find(x => x.path === input.type?.path) as { path: string; doc: UdmDocument } | undefined;
    if (!f) return gone;
    if (!s || !input.type) return refuse('Choose what the input is');
    const { found: { mapping, doc }, at } = f, there = mapping.schemas.find(x => x.document === s.doc.id), files = new Files(project);
    if (mapping.inputs.some(i => i.name === name)) refuse(`Two inputs are called "${name}"`);
    if (there && there.version !== s.doc.version) refuse(`This mapping uses version ${there.version} of this schema. A mapping can use only one version of a schema`);
    files.change(path, text => append(there ? text : append(text, [...at, 'schemas'], refTo(folderOf(path), s)), [...at, 'inputs'], { name, type: { document: s.doc.id, definition: input.type!.definition } }));
    return files.edit(path, id, `new input ${name}`, ask(boundIn(project, path, id, doc), `These places use the mapping. Each of them has to say afterwards where "${name}" comes from:`, 'Add the input'));
  });
}

export function renameInput(project: Project, path: string, id: string, was: string, input: string): Change {
  return attempt(() => {
    const f = find(project, path, id), name = goodName(input, was), i = f?.found.mapping.inputs.findIndex(x => x.name === was) ?? -1;
    if (!f || i < 0) return gone;
    const { found: { mapping, doc }, at } = f, files = new Files(project), bound = boundIn(project, path, id, doc).filter(b => b.inputs && Object.hasOwn(b.inputs, was));
    if (mapping.inputs.some((x, n) => n !== i && x.name === name)) refuse(`Two inputs are called "${name}"`);
    if (name === was) return { edit: { path, text: project.files.get(path)!.text!, label: '' } };
    if (bound.some(b => Object.hasOwn(b.inputs!, name))) refuse(`A place that uses the mapping has an input "${name}" already`);
    files.change(path, text => put(text, [...at, 'inputs', i], 'name', name, []));
    for (const r of renamed(readersOf(mapping, at), new Map([[givenAt([...at, 'inputs', i]), name]]))) files.change(path, text => put(text, r.at, 'from', r.from, []));
    for (const b of bound) files.change(b.path, text => rekey(text, [...b.at, 'inputs'], was, name));
    return files.edit(path, id, `renaming input ${was} to ${name}`, ask(bound, 'The new name is also written in the places that use the mapping:', 'Rename it everywhere'));
  });
}

export function removeInput(project: Project, path: string, id: string, name: string): Change {
  const f = find(project, path, id), i = f?.found.mapping.inputs.findIndex(x => x.name === name) ?? -1;
  if (!f || i < 0) return gone;
  const { found: { mapping, doc }, at } = f, uses = inputsOf(project, path, id)[i].uses, files = new Files(project);
  if (uses.length) return { refused: `${name} is still used by ${listed(uses)}` };
  if (mapping.inputs.length < 2) return { refused: 'A mapping needs at least one input' };
  const bound = boundIn(project, path, id, doc).filter(b => b.inputs && Object.hasOwn(b.inputs, name));
  // The input itself goes last, because the places in its own file are found by their position.
  for (const b of bound) files.change(b.path, text => cut(text, Object.keys(b.inputs!).length > 1 || b.at.at(-1) === 'use' ? [...b.at, 'inputs', name] : [...b.at, 'inputs']));
  files.change(path, text => cut(text, [...at, 'inputs', i]));
  return files.edit(path, id, `removing input ${name}`, ask(bound, `These places say where "${name}" comes from. That is removed too:`, 'Remove the input'));
}
