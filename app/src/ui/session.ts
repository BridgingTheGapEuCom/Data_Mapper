import { computed, inject, provide, reactive, ref, shallowRef, watch, type InjectionKey, type Ref } from 'vue';
import type { Finding, Findings } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { checkUnit, contentOf, fileName, folderOf, mappingsOf, openProject, Schemas, type Content, type Project, type Unit, unknownOf } from '../domain/project';
import { integrationWorkspace, mappingWorkspace, type Workspace } from '../domain/workspace';
import { integrationRelations, mappingRelations, type Relation } from '../domain/connections';
import { omissions, type Filled, type Found } from '../domain/cells';
import { withFiles, type Edit } from '../domain/edit';
import { checkSchema, SchemaModel } from '../domain/schema';
import type { FileEdit } from '../domain/change';
import type { PartRef } from '../domain/formats';
import { IntegrationModel } from '../domain/integration';
import { describe as describeCall } from '../domain/integrationEdit';
import type { Platform, ProjectFolder } from '../platform/platform';
import type { SchemaUser } from '../domain/schemaUse';

export type Kind = 'integration' | 'mapping' | 'schema' | 'payload';

/** An open document. A mapping definition is a document of its own, although a file can hold several. */
/** An import, an export and a comparison are tabs too, but not files of the project. Their path is that of the schema that they are about. */
export interface Doc { id: string; kind: Kind | 'import' | 'export' | 'compare' | 'connect' | 'again'; path: string; mapping?: string }

export const docId = (kind: Doc['kind'], path: string, mapping?: string) => [kind, path, mapping].filter(Boolean).join(':');

/** How a document is shown. It is kept in the browser and never in the project. */
export interface View {
  widths: Record<string, number>;
  /** The width of the space for connections after a column. */
  gaps: Record<string, number>;
  expanded: Record<string, string[]>;
  /** Message contexts that are open in a column of their own. */
  opened: string[];
  hidden: string[];
  /** The Mapping column of a layer, when it differs from the standard. */
  mapping: Record<string, { shown?: boolean; width?: number }>;
  /** The view of a schema: its structure, unless this says otherwise. */
  tab?: 'definitions';
  /** The level of detail of an integration: the overview, unless this says otherwise. */
  level?: 'details';
  /** What is selected in the overview: the key of a system, interface, message, part or call. */
  entity?: string;
  /** A row of a column, or one relationship. */
  selected?: { column: string; key: string } | { relation: string };
}

/** A question in a bar below the header, with the answers to choose from. "Cancel" is always one of them. */
export interface Question { text: string; items?: string[]; answers: string[]; done: (answer?: string) => void }
interface Step { n: number; doc: string; label: string; /** Nothing if the file is new. */ before?: Content; after: Content; /** The document that the step took away. Undo opens it again. */ gone?: Doc }
/** The changes of a file since it was opened. "saved" is the text in the folder; a new file has none before it is saved. */
interface Changes { saved?: Content; done: Step[]; undone: Step[] }

export type Theme = 'system' | 'light' | 'dark';
export type Mode = 'all' | 'focus' | 'hide';
interface Layout { theme: Theme; connections: Mode; problems: boolean; properties: { open: boolean; width: number }; systems: { open: boolean; width: number }; sidebar: { open: boolean; width: number; list: Kind } }
interface Saved { tabs: Doc[]; active?: string; views: Record<string, View> }

// Storage can be full, blocked or hold something old; the application works without it.
function load<T extends object>(key: string, standard: T): T {
  try { return { ...standard, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return standard; }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* only a preference is lost */ }
}

/** The files that say where the fields of a schema come from. */
const LINKS = /\.source\.json$/i;

export function createSession(platform: Platform) {
  const layout = reactive(load<Layout>('btg:layout', { theme: 'system', connections: 'all', problems: false, properties: { open: true, width: 340 }, systems: { open: false, width: 260 }, sidebar: { open: true, width: 280, list: 'integration' } }));
  watch(layout, () => save('btg:layout', layout));

  const folder = shallowRef<ProjectFolder>(), project = shallowRef<Project>();
  const docs = reactive<Saved>({ tabs: [], views: {} });
  const status = reactive({ busy: false, problem: '' }), question = shallowRef<Question>(), told = shallowRef(''), changes = shallowRef(new Map<string, Changes>()), allowed = new Set<string>();
  const key = () => `btg:project:${folder.value?.origin}:${folder.value?.name}`;
  watch(docs, () => { if (project.value) save(key(), docs); });

  /** Nothing is answered when the user cancels, or when another question takes the place of this one. */
  function ask(about: string | { text: string; items?: string[] }, ...answers: string[]) {
    question.value?.done();
    return new Promise<string | undefined>(resolve => { question.value = { ...typeof about === 'string' ? { text: about } : about, answers, done: a => { question.value = undefined; resolve(a); } }; });
  }

  const exists = (p: Project, d: Doc) => (d.kind === 'import' && !d.path) || p.files.has(d.path)
    && (d.kind === 'payload' || !p.broken.includes(d.path))
    && (d.kind !== 'mapping' || p.units.some(u => mappingsOf(u).some(m => m.path === d.path && m.mapping.id === d.mapping)));

  async function attempt(what: string, action: () => Promise<void>) {
    Object.assign(status, { busy: true, problem: '' });
    try { await action(); } catch (e) { status.problem = `${what} did not work: ${(e as Error).message}`; } finally { status.busy = false; }
  }
  function forget() { changes.value = new Map(); allowed.clear(); question.value?.done(); }
  async function use(next: ProjectFolder | undefined) {
    if (!next) return;
    const opened = openProject(await next.read());
    forget();
    project.value = undefined;
    folder.value = next;
    const saved = load<Saved>(key(), { tabs: [], views: {} });
    const tabs = saved.tabs.filter(d => d.kind !== 'import' && d.kind !== 'connect' && d.kind !== 'again' && exists(opened, d)); // the files of an import are not remembered
    Object.assign(docs, { ...saved, tabs, active: tabs.some(d => d.id === saved.active) ? saved.active : tabs[0]?.id });
    project.value = opened;
    // The examples need no permission, so they can open by themselves next time.
    save('btg:last', { examples: next.origin === 'examples' });
  }
  function show(next: Project) {
    docs.tabs = docs.tabs.filter(d => exists(next, d));
    if (!docs.tabs.some(d => d.id === docs.active)) docs.active = docs.tabs[0]?.id;
    project.value = next;
  }
  const unsaved = computed(() => [...changes.value].filter(([path, c]) => contentOf(project.value?.files.get(path)) !== c.saved).map(([path]) => path));
  /** Asks before unsaved changes are lost. */
  async function mayLose(answer: string) {
    const n = unsaved.value.length;
    return !n || await ask(`${n === 1 ? `${fileName(unsaved.value[0])} has` : `${n} files have`} changes that are not saved.`, answer) === answer;
  }
  async function reload() {
    if (!await mayLose('Discard the changes and reload')) return;
    await attempt('Reloading', async () => { const next = openProject(await folder.value!.read()); forget(); show(next); });
  }
  async function close() {
    if (!await mayLose('Discard the changes and close')) return;
    forget();
    project.value = undefined;
    folder.value = undefined;
    save('btg:last', {});
  }

  // ---- changes; every change is a new text of one file ----
  type Changed = { path: string; content: Content | undefined; next: Partial<Changes> };
  /** All files of a step together, so that the project is read only once. */
  function setFiles(list: Changed[]) {
    const p = project.value!, all = new Map(changes.value);
    for (const { path, next } of list) all.set(path, { ...all.get(path) ?? { saved: contentOf(p.files.get(path)), done: [], undone: [] }, ...next });
    changes.value = all;
    const other = list.filter(x => contentOf(p.files.get(x.path)) !== x.content);
    if (other.length) show(withFiles(p, new Map(other.map(x => [x.path, x.content]))));
  }
  const setText = (path: string, content: Content | undefined, next: Partial<Changes>) => setFiles([{ path, content, next }]);
  let steps = 0;
  /** A file with something that is not known here is not changed. The last check, because the controls are not offered. */
  function readOnly(edit: { path: string; also?: FileEdit['also'] }): boolean {
    const path = [edit, ...edit.also ?? []].map(x => x.path).find(x => unknownOf(project.value!, x).length);
    if (path !== undefined) status.problem = `Nothing was changed. ${path} is only for reading, because it has something that is not known here.`;
    return path !== undefined;
  }
  /** Makes a change. A mapping that is used in several places is changed only after a question. */
  async function apply(d: Doc, edit: Edit): Promise<boolean> {
    if (readOnly(edit)) return false;
    const name = project.value!.units.flatMap(mappingsOf).find(m => m.path === edit.path && m.mapping.id === edit.mapping)?.mapping.name ?? edit.mapping, uses = usesOf(edit.path, edit.mapping), key = `${edit.path}#${edit.mapping}`, before = project.value!.files.get(edit.path)!.text!;
    if (uses > 1 && !allowed.has(key)) {
      if (await ask(`The mapping "${name}" is used in ${uses} places. A change applies to all of them.`, 'Change it everywhere') === undefined) return false;
      // The answer can come after another change; the edit was made for the text before it.
      if (project.value?.files.get(edit.path)?.text !== before) return false;
      allowed.add(key);
    }
    record(d, edit);
    return true;
  }
  function record(d: Doc, edit: { path: string; text: string; label: string; also?: FileEdit['also'] }) {
    steps++;
    const made: Step[] = [];
    setFiles([...edit.also ?? [], edit].map(({ path, text }) => {
      const step: Step = { n: steps, doc: d.id, label: edit.label, before: contentOf(project.value!.files.get(path)), after: text };
      made.push(step);
      return { path, content: text, next: { done: [...changes.value.get(path)?.done ?? [], step], undone: [] } };
    }));
    if (!exists(project.value!, d)) { for (const s of made) s.gone = { ...d }; changes.value = new Map(changes.value); }
  }
  /** Changes a schema or an integration, or makes a new file. The question, if there is one, comes first. */
  async function applyFile(d: Doc, edit: FileEdit): Promise<boolean> {
    const p = project.value!, before = p.files.get(edit.path)?.text;
    if (edit.text === before && !edit.also?.length) return true;
    if (readOnly(edit)) return false;
    if (edit.question && await ask({ text: edit.question.text, items: edit.question.items }, edit.question.answer) === undefined) return false;
    // The answer can come after another change; the edit was made for what was there before it.
    if (project.value !== p) return false;
    record(d, edit);
    return true;
  }
  const pathsOf = (d?: Doc) => d?.kind === 'mapping' || d?.kind === 'schema' ? [d.path] : d?.kind === 'integration' ? [d.path, ...unitOf(d)?.mappingFiles.map(f => f.path) ?? []] : [];
  /** A new file that was saved stays: undo takes nothing out of the folder. */
  const stays = (c: Changes, step: Step) => step.before === undefined && c.saved !== undefined;
  /** The files that take part in a step. Nothing if one of them has a later change, which has to go first. */
  function together(n: number, list: 'done' | 'undone') {
    const all = [...changes.value].filter(([, c]) => c[list].some(s => s.n === n) && !(list === 'done' && stays(c, c[list].find(s => s.n === n)!)));
    return all.every(([, c]) => c[list].at(-1)!.n === n) ? all.map(([path, c]) => ({ path, step: c[list].at(-1)! })) : [];
  }
  /** The latest change of all, if it took its own document away. No document in front could undo it. */
  function removed() {
    const step = [...changes.value.values()].flatMap(c => c.done.slice(-1)).sort((a, b) => b.n - a.n)[0], files = step?.gone ? together(step.n, 'done') : [];
    return files.length ? { step, files } : undefined;
  }
  // Undo works on the files of the document in front, so that nothing changes out of sight. A step can have more files.
  function last(d: Doc | undefined, list: 'done' | 'undone') {
    const found = pathsOf(d).flatMap(path => { const c = changes.value.get(path), step = c?.[list].at(-1); return step && !(list === 'done' && stays(c!, step)) ? [step] : []; }).sort((a, b) => list === 'done' ? b.n - a.n : a.n - b.n)[0];
    const files = found ? together(found.n, list) : [];
    return files.length ? { step: found, files } : undefined;
  }
  const active = computed(() => docs.tabs.find(d => d.id === docs.active));
  const nextUndo = computed(() => removed() ?? last(active.value, 'done')), nextRedo = computed(() => last(active.value, 'undone'));
  function undo() {
    const x = nextUndo.value;
    if (!x) return;
    const { gone } = x.step;
    setFiles(x.files.map(({ path, step }) => { const c = changes.value.get(path)!; return { path, content: step.before, next: { done: c.done.slice(0, -1), undone: [...c.undone, step] } }; }));
    if (gone && exists(project.value!, gone)) openDoc(gone.kind, gone.path, gone.mapping);
    told.value = `Undone: ${x.step.label}`;
  }
  function redo() {
    const x = nextRedo.value;
    if (!x) return;
    setFiles(x.files.map(({ path, step }) => { const c = changes.value.get(path)!; return { path, content: step.after, next: { done: [...c.done, step], undone: c.undone.slice(0, -1) } }; }));
    told.value = `Done again: ${x.step.label}`;
  }
  /** Writes all changed files. One that was changed by something else is not touched before the user decides. */
  const saveAll = () => attempt('Saving', async () => {
    const f = folder.value!;
    if (!f.write) return;
    // What a schema names comes before the schema. So if this ends too early, no schema leads to a file that is not there,
    // and the one in the folder still belongs to its own links.
    const turn = (path: string) => contentOf(project.value!.files.get(path)) instanceof Uint8Array ? 0 : LINKS.test(path) ? 1 : 2;
    for (const path of unsaved.value.toSorted((a, b) => turn(a) - turn(b))) {
      const original = contentOf(project.value!.files.get(path));
      if (original instanceof Uint8Array) {
        // Comes before the schema that names it. What is in the folder is never overwritten, not even after a question.
        if (!(await f.write(path, original)).done) throw new Error(`${path} is in the folder already, and an original is not overwritten. Undo the import, reload, and import again.`);
        setText(path, original, { saved: original });
        continue;
      }
      let expected = changes.value.get(path)!.saved as string | undefined;
      for (;;) {
        const text = project.value!.files.get(path)!.text!, result = await f.write(path, text, expected);
        // A new file with links is never the one that is there. The schema that names it is not written either.
        if (!result.done && expected === undefined && LINKS.test(path) && result.found !== text) throw new Error(`${path} is in the folder already, and it is not overwritten. Nothing that belongs to it was saved. Undo the change, reload, and make it again.`);
        if (result.done || (expected === undefined && LINKS.test(path))) { setText(path, project.value!.files.get(path)!.text!, { saved: text }); break; }
        const [mine, theirs] = ['Overwrite it with my version', 'Load it and lose my changes'];
        const answer = await ask(`${path} ${result.found === undefined ? 'is no longer in the folder' : expected === undefined ? 'is in the folder already' : 'was changed by something else since it was opened'}. It was not saved.`, mine, ...result.found === undefined ? [] : [theirs]);
        if (folder.value !== f || answer === undefined) return;
        if (answer === theirs) { setText(path, result.found!, { saved: result.found!, done: [], undone: [] }); break; }
        // Compared again, with what the user has just been told about.
        expected = result.found;
      }
    }
    told.value = 'Saved';
  });

  function openDoc(kind: Doc['kind'], path: string, mapping?: string) {
    const id = docId(kind, path, mapping);
    if (!docs.tabs.some(d => d.id === id)) docs.tabs.push({ id, kind, path, mapping });
    docs.active = id;
  }
  /** Makes a new file, or a new mapping in one, and opens it. */
  async function create(kind: Kind, edit: FileEdit): Promise<boolean> {
    const mapping = kind === 'mapping' ? edit.select : undefined;
    if (!await applyFile({ id: docId(kind, edit.path, mapping), kind, path: edit.path, mapping }, edit)) return false;
    openDoc(kind, edit.path, mapping);
    return true;
  }
  function closeDoc(id: string) {
    const i = docs.tabs.findIndex(d => d.id === id);
    if (i < 0) return;
    docs.tabs.splice(i, 1);
    if (docs.active === id) docs.active = (docs.tabs[i] ?? docs.tabs[i - 1])?.id;
  }
  function view(id: string): View {
    docs.views[id] ??= { widths: {}, gaps: {}, expanded: {}, opened: [], hidden: [], mapping: {} };
    docs.views[id].gaps ??= {};
    docs.views[id].mapping ??= {};
    // Read again, because the assigned object itself is not reactive.
    return docs.views[id];
  }

  // Checked once for each version of the project.
  const checks = computed(() => {
    const p = project.value, done = new Map<Unit, Findings>();
    return (unit: Unit) => done.get(unit) ?? done.set(unit, checkUnit(p!, unit)).get(unit)!;
  });
  // The same for schemas, which are checked and shown one at a time.
  const schemas = computed(() => {
    const p = project.value, done = new Map<string, { model: SchemaModel; findings: Finding[] } | undefined>();
    return (path: string) => {
      if (!done.has(path)) { const doc = p?.schemas.find(s => s.path === path)?.doc; done.set(path, doc && { model: new SchemaModel(doc), findings: checkSchema(p!, path) }); }
      return done.get(path);
    };
  });
  const schemaOf = (d: Doc) => d.kind === 'schema' ? schemas.value(d.path)?.model : undefined;
  const unitOf = (d: Doc) => project.value?.units.find(u => d.kind === 'integration' ? u.integration?.path === d.path : d.kind === 'mapping' && u.mappingFiles.some(f => f.path === d.path));
  const mappingOf = (d: Doc) => { const u = unitOf(d); return u && mappingsOf(u).find(m => m.path === d.path && m.mapping.id === d.mapping); };

  function workspaceOf(d: Doc): Workspace | undefined {
    const unit = unitOf(d), found = d.kind === 'mapping' ? mappingOf(d) : undefined;
    if (found) return mappingWorkspace(project.value!, found.path, found.mapping);
    return unit?.integration && d.kind === 'integration' ? integrationWorkspace(project.value!, unit, checks.value(unit)) : undefined;
  }
  function relationsOfDoc(d: Doc): Relation[] {
    const unit = unitOf(d), found = d.kind === 'mapping' ? mappingOf(d) : undefined;
    return found ? mappingRelations(found.mapping, found.doc.mappings) : unit?.integration && d.kind === 'integration' ? integrationRelations(unit) : [];
  }
  /** Names for all IDs that a finding or an operation of this document can contain. */
  function namesOf(d: Doc): Map<string, string> {
    if (d.kind === 'schema') return schemaOf(d)?.names() ?? new Map();
    const unit = unitOf(d), p = project.value;
    if (!unit || !p) return new Map();
    const names = new Map<string, string>();
    const add = (refs: ConstructorParameters<typeof Schemas>[1], from: string) => new Schemas(p, refs, from).names().forEach((name, id) => names.set(id, name));
    for (const m of mappingsOf(unit)) { add(m.mapping.schemas, folderOf(m.path)); names.set(m.mapping.id, `"${m.mapping.name ?? m.mapping.id}"`); }
    const doc = unit.integration?.doc;
    if (!doc) return names;
    add(doc.schemas, unit.folder);
    const model = new IntegrationModel(doc);
    for (const c of model.calls) names.set(c.id, c.system?.name ?? c.id);
    model.names().forEach(([id, name]) => names.set(id, name));
    return names;
  }
  /** What the Mapping column needs: the operations of a document and what its mappings leave out. */
  function filledOf(d: Doc, relations: Relation[], names: Map<string, string>): Filled {
    const unit = unitOf(d), all = new Map(unit && mappingsOf(unit).map(m => [m.mapping.id, { mapping: m.mapping, others: m.doc.mappings }])), one = d.kind === 'mapping' ? mappingOf(d) : undefined;
    const find = (id: string): Found | undefined => one ? { mapping: one.mapping, others: one.doc.mappings } : all.get(id);
    if (one) return { relations, find, names, omitted: omissions(find('')!, 'output'), parts: new Map([['output', '']]) };
    const omitted = new Map<string, string>(), parts = new Map<string, string>();
    (function visit(calls) {
      for (const c of calls) {
        for (const n of c.notMapped ?? []) omitted.set(`${c.id}/${n.part}`, n.reason);
        for (const f of c.fills ?? []) {
          const found = find(f.mapping ?? ''), part = `${c.id}/${f.part}`;
          if (!found) continue;
          const inputs = Object.entries(f.inputs ?? {}).map(([name, s]) => `${name}: ${names.get(s.call) ?? s.call} ${names.get(s.part) ?? s.part}`);
          parts.set(part, `mapping "${found.mapping.name ?? found.mapping.id}"${inputs.length ? ` (${inputs.join(', ')})` : ''}`);
          omissions(found, part).forEach((reason, key) => omitted.set(key, reason));
        }
        visit(c.calls ?? []);
      }
    })(unit?.integration?.doc.flow.calls ?? []);
    return { relations, find, names, omitted, parts };
  }
  /** In how many places a mapping is used: message parts that it fills, and other mappings that reuse it. */
  function usesOf(path: string, id: string) {
    let n = 0;
    for (const u of project.value?.units ?? []) {
      const file = u.mappingFiles.find(f => f.path === path);
      if (!file) continue;
      (function visit(calls) { for (const c of calls) { n += (c.fills ?? []).filter(f => f.mapping === id).length; visit(c.calls ?? []); } })(u.integration?.doc.flow.calls ?? []);
      (function visit(x: unknown) {
        if (!x || typeof x !== 'object') return;
        if ((x as { use?: { mapping?: string } }).use?.mapping === id) n++;
        Object.values(x).forEach(visit);
      })(file.doc.mappings);
    }
    return n;
  }
  /** A finding to show in a document, chosen in the list of problems. */
  const wanted = shallowRef<{ doc: string; finding: Finding; /** The key of a field to show, when it is known. */ field?: string }>();
  /** A line of a file to show, when it is opened from somewhere that talks about it. */
  const wantedLine = shallowRef<{ path: string; line: number }>();
  function showLine(path: string, line?: number) { wantedLine.value = line === undefined ? undefined : { path, line }; openDoc('payload', path); }
  /** Opens a schema and shows one of its definitions or fields. "field" is the way to a field, when it is in several places. */
  function openDefinition(path: string, id: string, field?: string) {
    openDoc('schema', path);
    wanted.value = { doc: docId('schema', path), field, finding: { severity: 'info', rule: 'reference', message: '', at: { id } } };
  }
  /** Shows where a mapping or an integration uses something of a schema. */
  function showUser(u: SchemaUser) {
    const kind = u.mapping === undefined ? 'integration' : 'mapping';
    openDoc(kind, u.path, u.mapping);
    wanted.value = { doc: docId(kind, u.path, u.mapping), field: u.field, finding: { severity: 'info', rule: 'reference', message: '', at: { ...u.part } } };
  }

  /** Shows a message part of a call in its integration. */
  function showPart(path: string, at: PartRef) {
    openDoc('integration', path);
    wanted.value = { doc: docId('integration', path), finding: { severity: 'info', rule: 'reference', message: '', at: { ...at } } };
  }
  /** Where a mapping definition is used in the integrations: the message parts that it fills. */
  function partsFilledBy(d: Doc): { path: string; ref: PartRef; part: string; where: string; integration: string }[] {
    if (d.kind !== 'mapping') return [];
    return (project.value?.units ?? []).filter(u => u.integration && u.mappingFiles.some(f => f.path === d.path)).flatMap(u => {
      const { path, doc } = u.integration!, model = new IntegrationModel(doc);
      return model.filledBy(d.mapping!).map(e => ({ path, ref: { call: e.use.id, part: e.part.id }, part: model.title(e), where: describeCall(e.use), integration: doc.name ?? fileName(path) }));
    });
  }

  function titleOf(d: Doc) {
    const p = project.value;
    return (d.kind === 'integration' ? unitOf(d)?.integration?.doc.name : d.kind === 'mapping' ? mappingOf(d)?.mapping.name ?? d.mapping
      : d.kind === 'import' && !d.path ? 'Import schema' : d.kind === 'export' || d.kind === 'import' || d.kind === 'compare' || d.kind === 'connect' || d.kind === 'again' ? `${{ export: 'Export', import: 'New version', compare: 'Original', connect: 'Connect', again: 'Read again' }[d.kind]}: ${p?.schemas.find(s => s.path === d.path)?.doc.name ?? fileName(d.path)}` : d.kind === 'schema' ? p?.schemas.find(s => s.path === d.path)?.doc.name : undefined) ?? fileName(d.path);
  }
  /** The findings and progress of a document: all of an integration, or only one mapping. */
  function resultOf(d: Doc) {
    if (d.kind === 'schema') { const s = schemas.value(d.path); return s && { findings: s.findings, progress: undefined }; }
    const unit = unitOf(d);
    if (!unit) return undefined;
    const all = checks.value(unit), id = d.kind === 'integration' ? unit.integration!.doc.id : d.mapping!;
    // What is wrong with the file concerns each mapping in it.
    const file = unit.mappingFiles.find(f => f.path === d.path)?.doc.id;
    return { findings: d.kind === 'integration' ? [...all] : all.filter(f => f.at.mapping === id || (!f.at.mapping && f.at.id === file)), progress: all.progress.get(id) };
  }

  return {
    platform, layout, folder, project, docs, status, question, told, ask, apply, applyFile, undo, redo, nextUndo, nextRedo, unsaved, saveAll, pathsOf, view, openDoc, create, closeDoc, reload, close, unitOf, schemaOf, mappingOf, workspaceOf, relationsOfDoc, namesOf, filledOf, usesOf, wanted, wantedLine, showLine, openDefinition, showUser, showPart, partsFilledBy, titleOf, resultOf,
    active,
    open: (what: string, get: () => Promise<ProjectFolder | undefined>) => attempt(what, async () => use(await get())),
    startsWithExamples: () => load<{ examples?: boolean }>('btg:last', {}).examples === true,
  };
}

export type Session = ReturnType<typeof createSession>;
const session: InjectionKey<Session> = Symbol('session');
export const provideSession = (s: Session) => provide(session, s);
export const useSession = () => inject(session)!;

const locked: InjectionKey<Ref<boolean>> = Symbol('locked');
/** Says to everything in a document that its file is only for reading. */
export function provideLocked(s: Session, doc: Doc) {
  const is = computed(() => Boolean(s.project.value) && unknownOf(s.project.value!, doc.path).length > 0);
  provide(locked, is);
  return is;
}
export const useLocked = () => inject(locked, ref(false));
