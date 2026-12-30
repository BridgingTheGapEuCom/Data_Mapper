import { write } from './xsdWrite';
import { fileName } from '../project';
import type { Adapter, Choice, Decisions, Found } from './adapter';
import { Blocked, Stop, type Report } from './report';
import type { Reference, Sources } from './sources';
import { isXml, XML_NS, type Node } from './xml';
import { XsdReader } from './xsdRead';
import { XSD } from './xsdTypes';

// XSD 1.0, and what is the same in 1.1. A schema can be in several files, which are looked at as one.

const isXsd = (n: Node, ...names: string[]) => n.uri === XSD && (!names.length || names.includes(n.local));

/** A file, for one namespace. A file without a namespace gets the one of the file that includes it. */
export interface File { place: string; root: Node; uri: string }
export type Kind = 'element' | 'type' | 'attribute' | 'group' | 'attributeGroup';
/** Something with a name at the start of a file. */
export interface Component { kind: Kind; local: string; uri: string; node: Node; file: File }

const KINDS: Record<string, Kind> = { element: 'element', complexType: 'type', simpleType: 'type', attribute: 'attribute', group: 'group', attributeGroup: 'attributeGroup' };
const REMOTE = /^[a-z][a-z\d+.-]*:/i;
/** Where the other file is. For an import, the namespace says which one is meant, and an address on the internet is only a hint. */
function locationOf(n: Node): string | undefined {
  const { schemaLocation: at, namespace } = n.attrs;
  if (n.local !== 'import') return at?.trim();
  if (namespace === XML_NS) return undefined;
  return at !== undefined && !REMOTE.test(at.trim()) ? at.trim() : namespace;
}
const others = (root: Node) => root.nodes.filter(n => isXsd(n, 'include', 'import', 'redefine', 'override'));
const references = (v: unknown): Reference[] => isXml(v) ? others(v).flatMap(n => { const reference = locationOf(n); return reference ? [{ reference, at: n.pointer }] : []; }) : [];

export class Schema {
  readonly files: File[] = [];
  private readonly all = new Map<string, Component[]>();
  /** Why something can be missing. */
  readonly missing: { uri: string; text: string; /** What leads there. */ file: string; pointer: string }[] = [];
  /** Which file includes or imports which other one. */
  readonly edges: { from: string; to: string; import: boolean }[] = [];
  constructor(private readonly sources: Sources, private readonly report?: Report) {
    const root = sources.placed.get(sources.main)!.parsed.value as Node;
    this.visit(sources.main, root.attrs.targetNamespace ?? '');
    for (const f of this.files) for (const node of f.root.nodes) if (isXsd(node) && Object.hasOwn(KINDS, node.local) && node.attrs.name) {
      const kind = KINDS[node.local], key = `${kind} {${f.uri}}${node.attrs.name}`, there = this.all.get(key) ?? [];
      // A file that is reached in two ways has everything only once.
      if (!there.some(c => c.node === node)) this.all.set(key, [...there, { kind, local: node.attrs.name, uri: f.uri, node, file: f }]);
    }
  }
  private visit(place: string, uri: string) {
    if (this.files.some(f => f.place === place && f.uri === uri)) return;
    const file: File = { place, root: this.sources.placed.get(place)!.parsed.value as Node, uri };
    this.files.push(file);
    for (const n of others(file.root)) {
      const block = (code: string, text: string) => this.report?.note({ outcome: 'blocking', code, text, significant: true, at: fileName(place), external: { file: place, pointer: n.pointer } });
      if (n.local === 'redefine' || n.local === 'override') { block('redefine', `"${n.local}" changes types of another file, which is not supported`); continue; }
      const to = locationOf(n), wanted = n.local === 'import' ? n.attrs.namespace ?? '' : uri;
      if (!to) { if (wanted !== XML_NS) this.missing.push({ uri: wanted, text: 'The file does not say where it is.', file: place, pointer: n.pointer }); continue; }
      try {
        const t = this.sources.target(place, n.pointer, to), own = (t.value as Node).attrs.targetNamespace;
        if (own !== undefined ? own !== wanted : n.local === 'import' && wanted) { block('other-namespace', `"${to}" describes the namespace "${own ?? ''}", not "${wanted}"`); continue; }
        this.edges.push({ from: place, to: t.place, import: n.local === 'import' });
        this.visit(t.place, own ?? wanted);
      } catch (e) { if (!(e instanceof Blocked)) throw e; this.missing.push({ uri: wanted, text: e.message, file: place, pointer: n.pointer }); }
    }
  }
  /** What the main file and the files that it includes describe. */
  offered(): Component[] { const [{ uri }] = this.files; return [...this.all.values()].flat().filter(c => c.uri === uri && (c.kind === 'element' || c.kind === 'type')); }
  every(kind: Kind) { return [...this.all.values()].flat().filter(c => c.kind === kind); }
  has(kind: Kind, uri: string, local: string) { return this.all.has(`${kind} {${uri}}${local}`); }

  /** What a name with a prefix means at a place. */
  name(value: string, at: Node, file: File): { uri: string; local: string } {
    const [a, b] = value.trim().split(':'), prefix = b === undefined ? '' : a, local = b ?? a;
    if (prefix === 'xml') return { uri: XML_NS, local };
    if (prefix && !Object.hasOwn(at.scope, prefix)) throw new Blocked('bad-reference', `The prefix in "${value}" is not defined`);
    const uri = Object.hasOwn(at.scope, prefix) ? at.scope[prefix] : '';
    return { uri: uri || (file.root.attrs.targetNamespace === undefined ? file.uri : ''), local };
  }
  find(kind: Kind, { uri, local }: { uri: string; local: string }): Component {
    const all = this.all.get(`${kind} {${uri}}${local}`) ?? [], what = { element: 'element', type: 'type', attribute: 'attribute', group: 'group', attributeGroup: 'attribute group' }[kind];
    if (all.length > 1) throw new Blocked('same-name', `There are ${all.length} descriptions of the ${what} "${local}"`);
    if (all.length) return all[0];
    const why = this.missing.filter(m => m.uri === uri).map(m => m.text);
    throw new Blocked('missing-definition', `The ${what} "${local}"${uri ? ` of "${uri}"` : ''} is not in the files. ${why.length ? why.join(' ') : 'Nothing describes it.'}`);
  }
}

export const keyOf = (c: Pick<Component, 'kind' | 'local'>) => `${c.kind} ${c.local}`;
function choices(sources: Sources): Choice[] {
  const s = new Schema(sources), all = new Map(s.offered().map(c => [keyOf(c), c]));
  return [...all.values()].sort((a, b) => Number(a.kind === 'type') - Number(b.kind === 'type')).map(c => ({ key: keyOf(c), label: c.kind === 'type' && all.has(`element ${c.local}`) ? `${c.local} (type)` : c.local }));
}
function read(sources: Sources, chosen: Set<string>, report: Report, { picked, reading }: Decisions): Found {
  const schema = new Schema(sources, report), reader = new XsdReader(schema, report, picked, reading), tops = schema.offered().filter(c => chosen.has(keyOf(c)));
  return { origins: reader.origins, definitions: reader.run([...tops.filter(c => c.kind === 'element'), ...tops.filter(c => c.kind === 'type')]) };
}

/** The namespace that a file is for, to begin with. A look is enough, because the architect sees it and can change it. */
export function namespaceOf(text: string): string {
  const found = /<(?:[\w.-]+:)?schema\b[^>]*?\stargetNamespace\s*=\s*(["'])(.*?)\1/s.exec(text.replace(/<!--.*?-->/gs, ''))?.[2] ?? '';
  return found.trim().replaceAll('&amp;', '&');
}

export const xsd: Adapter = {
  id: 'xsd', label: 'XSD', ending: 'xsd', recognises: isXml, references, versions: () => undefined, choices, read, write,
  areas: v => {
    const n = v as Node;
    if (!isXsd(n, 'schema')) throw new Stop('format', `This is XML, but not an XSD. It starts with "${n.local}".`);
    const id = n.attrs.targetNamespace?.split('#')[0];
    return [{ pointer: '', ...id && { id }, names: new Map<string, string[]>(), moving: new Set<string>() }];
  },
};
