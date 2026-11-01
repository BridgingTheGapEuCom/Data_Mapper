import { CHANNELS, fieldKey, type Channel, type FieldNode, type MappingDoc } from './types'

export type Row = {
  key: string
  path: string
  node: FieldNode
  level: number
  hasChildren: boolean
  expanded: boolean
}

/**
 * Flatten a field tree into the visible rows for a pane, honouring collapse
 * state and an optional name filter.
 *
 * A filter keeps a row when the row itself matches or any descendant does, so
 * you never lose the path down to a hit (the behaviour of Boomi's per-pane
 * filter box).
 */
export function flatten(
  nodes: FieldNode[],
  opts: {
    hopId: string
    channel: Channel
    /** Full field keys whose children are hidden. */
    collapsed: ReadonlySet<string>
    filter?: string
  },
): Row[] {
  const needle = opts.filter?.trim().toLowerCase() ?? ''
  const rows: Row[] = []

  const matches = (node: FieldNode): boolean => {
    if (!needle) return true
    if (node.name.toLowerCase().includes(needle)) return true
    return (node.children ?? []).some(matches)
  }

  const visit = (node: FieldNode, parentPath: string, level: number) => {
    if (!matches(node)) return
    const path = parentPath ? `${parentPath}/${node.name}` : node.name
    const key = fieldKey(opts.hopId, opts.channel, path)
    const children = node.children ?? []
    // A filter forces subtrees open, otherwise hits stay hidden behind a chevron.
    const expanded = needle ? true : !opts.collapsed.has(key)
    rows.push({ key, path, node, level, hasChildren: children.length > 0, expanded })
    if (expanded) for (const child of children) visit(child, path, level + 1)
  }

  for (const node of nodes) visit(node, '', 0)
  return rows
}

/** Ancestor paths of `path`, nearest last. */
export function ancestorPaths(path: string): string[] {
  const parts = path.split('/')
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'))
}

/** Number of fields in a tree, parents included. An undeclared channel is empty. */
export function countFields(nodes: FieldNode[] | undefined): number {
  if (!nodes) return 0
  return nodes.reduce((total, node) => total + 1 + countFields(node.children), 0)
}

/**
 * Field count per channel across every hop. Every channel gets an entry, so an
 * empty channel can be disabled in the picker rather than shown blank.
 */
export function channelFieldCounts(doc: MappingDoc): Map<Channel, number> {
  const counts = new Map<Channel, number>()
  for (const { id } of CHANNELS) {
    counts.set(
      id,
      doc.hops.reduce((total, hop) => total + countFields(hop.channels[id]), 0),
    )
  }
  return counts
}

/** Keys of every field with children in one channel — what collapse-all collapses. */
export function collapsibleKeys(doc: MappingDoc, channel: Channel): string[] {
  const keys: string[] = []
  const walk = (nodes: FieldNode[], hopId: string, parentPath: string) => {
    for (const node of nodes) {
      const path = parentPath ? `${parentPath}/${node.name}` : node.name
      if (node.children?.length) {
        keys.push(fieldKey(hopId, channel, path))
        walk(node.children, hopId, path)
      }
    }
  }
  for (const hop of doc.hops) walk(hop.channels[channel] ?? [], hop.id, '')
  return keys
}
