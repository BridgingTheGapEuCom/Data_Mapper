import { computed, inject, provide, reactive, shallowRef, watch, type InjectionKey } from 'vue';
import type { Finding, Findings } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { checkUnit, fileName, folderOf, mappingsOf, openProject, Schemas, type Project, type Unit } from '../domain/project';
import { integrationWorkspace, mappingWorkspace, type Workspace } from '../domain/workspace';
import { integrationRelations, mappingRelations, type Relation } from '../domain/connections';
import { omissions, type Filled, type Found } from '../domain/cells';
import type { Platform, ProjectFolder } from '../platform/platform';

export type Kind = 'integration' | 'mapping' | 'schema' | 'payload';

/** An open document. A mapping definition is a document of its own, although a file can hold several. */
export interface Doc { id: string; kind: Kind; path: string; mapping?: string }

export const docId = (kind: Kind, path: string, mapping?: string) => [kind, path, mapping].filter(Boolean).join(':');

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
  /** A row of a column, or one relationship. */
  selected?: { column: string; key: string } | { relation: string };
}

export type Theme = 'system' | 'light' | 'dark';
export type Mode = 'all' | 'focus' | 'hide';
interface Layout { theme: Theme; connections: Mode; problems: boolean; sidebar: { open: boolean; width: number; list: Kind } }
interface Saved { tabs: Doc[]; active?: string; views: Record<string, View> }

// Storage can be full, blocked or hold something old; the application works without it.
function load<T extends object>(key: string, standard: T): T {
  try { return { ...standard, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return standard; }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* only a preference is lost */ }
}

export function createSession(platform: Platform) {
  const layout = reactive(load<Layout>('btg:layout', { theme: 'system', connections: 'all', problems: false, sidebar: { open: true, width: 280, list: 'integration' } }));
  watch(layout, () => save('btg:layout', layout));

  const folder = shallowRef<ProjectFolder>(), project = shallowRef<Project>();
  const docs = reactive<Saved>({ tabs: [], views: {} });
  const status = reactive({ busy: false, problem: '' });
  const key = () => `btg:project:${folder.value?.origin}:${folder.value?.name}`;
  watch(docs, () => { if (project.value) save(key(), docs); });

  const exists = (p: Project, d: Doc) => p.files.has(d.path)
    && (d.kind === 'payload' || !p.broken.includes(d.path))
    && (d.kind !== 'mapping' || p.units.some(u => mappingsOf(u).some(m => m.path === d.path && m.mapping.id === d.mapping)));

  async function attempt(what: string, action: () => Promise<void>) {
    Object.assign(status, { busy: true, problem: '' });
    try { await action(); } catch (e) { status.problem = `${what} did not work: ${(e as Error).message}`; } finally { status.busy = false; }
  }
  async function use(next: ProjectFolder | undefined) {
    if (!next) return;
    const opened = openProject(await next.read());
    project.value = undefined;
    folder.value = next;
    const saved = load<Saved>(key(), { tabs: [], views: {} });
    const tabs = saved.tabs.filter(d => exists(opened, d));
    Object.assign(docs, { ...saved, tabs, active: tabs.some(d => d.id === saved.active) ? saved.active : tabs[0]?.id });
    project.value = opened;
    // The examples need no permission, so they can open by themselves next time.
    save('btg:last', { examples: next.origin === 'examples' });
  }
  const reload = () => attempt('Reloading', async () => {
    const next = openProject(await folder.value!.read());
    docs.tabs = docs.tabs.filter(d => exists(next, d));
    if (!docs.tabs.some(d => d.id === docs.active)) docs.active = docs.tabs[0]?.id;
    project.value = next;
  });
  function close() {
    project.value = undefined;
    folder.value = undefined;
    save('btg:last', {});
  }

  function openDoc(kind: Kind, path: string, mapping?: string) {
    const id = docId(kind, path, mapping);
    if (!docs.tabs.some(d => d.id === id)) docs.tabs.push({ id, kind, path, mapping });
    docs.active = id;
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
    const unit = unitOf(d), p = project.value;
    if (!unit || !p) return new Map();
    const names = new Map<string, string>();
    const add = (refs: ConstructorParameters<typeof Schemas>[1], from: string) => new Schemas(p, refs, from).names().forEach((name, id) => names.set(id, name));
    for (const m of mappingsOf(unit)) { add(m.mapping.schemas, folderOf(m.path)); names.set(m.mapping.id, `"${m.mapping.name ?? m.mapping.id}"`); }
    const doc = unit.integration?.doc;
    if (!doc) return names;
    add(doc.schemas, unit.folder);
    const systems = new Map(doc.systems.flatMap(s => (s.interfaces ?? []).map(i => [i.id, s.name] as const)));
    (function visit(calls) { for (const c of calls) { names.set(c.id, systems.get(c.interface) ?? c.id); visit(c.calls ?? []); } })(doc.flow.calls);
    for (const l of workspaceOf({ id: '', kind: 'integration', path: unit.integration!.path })?.layers ?? []) for (const c of l.contexts) for (const s of c.sections) for (const x of s.parts) names.set(x.ref.part, [s.label, x.label].filter(Boolean).join(' '));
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
  const wanted = shallowRef<{ doc: string; finding: Finding }>();

  function titleOf(d: Doc) {
    const p = project.value;
    return (d.kind === 'integration' ? unitOf(d)?.integration?.doc.name : d.kind === 'mapping' ? mappingOf(d)?.mapping.name ?? d.mapping
      : d.kind === 'schema' ? p?.schemas.find(s => s.path === d.path)?.doc.name : undefined) ?? fileName(d.path);
  }
  /** The findings and progress of a document: all of an integration, or only one mapping. */
  function resultOf(d: Doc) {
    const unit = unitOf(d);
    if (!unit) return undefined;
    const all = checks.value(unit), id = d.kind === 'integration' ? unit.integration!.doc.id : d.mapping!;
    return { findings: d.kind === 'integration' ? [...all] : all.filter(f => f.at.mapping === id), progress: all.progress.get(id) };
  }

  return {
    platform, layout, folder, project, docs, status, view, openDoc, closeDoc, reload, close, unitOf, mappingOf, workspaceOf, relationsOfDoc, namesOf, filledOf, usesOf, wanted, titleOf, resultOf,
    active: computed(() => docs.tabs.find(d => d.id === docs.active)),
    open: (what: string, get: () => Promise<ProjectFolder | undefined>) => attempt(what, async () => use(await get())),
    startsWithExamples: () => load<{ examples?: boolean }>('btg:last', {}).examples === true,
  };
}

export type Session = ReturnType<typeof createSession>;
const session: InjectionKey<Session> = Symbol('session');
export const provideSession = (s: Session) => provide(session, s);
export const useSession = () => inject(session)!;
