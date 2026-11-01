import { fieldKey, type Channel, type Link, type MappingDoc } from '../../core/types'

/**
 * The north-star feature: given one field, find every field it flows to or from
 * across the whole chain, plus the links that carry it.
 *
 * Subtree-aware — selecting `addresses` lights up the flows of everything
 * beneath it, which is what makes a 5-hop view readable.
 */

export type Lineage = {
  /** Every field occurrence on the flow path, as `fieldKey` strings. */
  fields: Set<string>
  /** Every link on the flow path, by link id. */
  links: Set<string>
}

export const EMPTY_LINEAGE: Lineage = { fields: new Set(), links: new Set() }

export type Seed = { hopId: string; channel: Channel; path: string }

/** True when `path` is `ancestor` or sits beneath it. */
function covers(ancestor: string, path: string): boolean {
  return path === ancestor || path.startsWith(ancestor + '/')
}

/** True when either path covers the other — a subtree match in either direction. */
function related(a: string, b: string): boolean {
  return covers(a, b) || covers(b, a)
}

type Adjacency = {
  /** links whose source hop+channel is this key prefix */
  out: Map<string, Link[]>
  /** links whose target hop+channel is this key prefix */
  in: Map<string, Link[]>
}

function hopChannelKey(hopId: string, channel: Channel): string {
  return `${hopId}::${channel}`
}

/** Bucket links by hop+channel so traversal doesn't rescan the whole document. */
export function buildAdjacency(doc: MappingDoc): Adjacency {
  const out = new Map<string, Link[]>()
  const inc = new Map<string, Link[]>()
  for (const link of doc.links) {
    const o = hopChannelKey(link.fromHop, link.channel)
    const i = hopChannelKey(link.toHop, link.channel)
    ;(out.get(o) ?? out.set(o, []).get(o)!).push(link)
    ;(inc.get(i) ?? inc.set(i, []).get(i)!).push(link)
  }
  return { out, in: inc }
}

export function computeLineage(doc: MappingDoc, seed: Seed, adjacency?: Adjacency): Lineage {
  const adj = adjacency ?? buildAdjacency(doc)
  const fields = new Set<string>([fieldKey(seed.hopId, seed.channel, seed.path)])
  const links = new Set<string>()

  // Two independent walks. A field reached downstream should keep going
  // downstream only — walking back up would drag in sibling flows that merely
  // share a target, which reads as noise.
  walk('forward')
  walk('backward')

  function walk(direction: 'forward' | 'backward') {
    const queue: Seed[] = [seed]
    const seen = new Set<string>([fieldKey(seed.hopId, seed.channel, seed.path)])

    while (queue.length > 0) {
      const current = queue.shift()!
      const bucket = direction === 'forward' ? adj.out : adj.in
      const candidates = bucket.get(hopChannelKey(current.hopId, current.channel)) ?? []

      for (const link of candidates) {
        const nearEnds = direction === 'forward' ? link.from : [link.to]
        const farEnds = direction === 'forward' ? [link.to] : link.from
        const farHop = direction === 'forward' ? link.toHop : link.fromHop

        if (!nearEnds.some((e) => related(e.path, current.path))) continue
        links.add(link.id)

        for (const far of farEnds) {
          const key = fieldKey(farHop, link.channel, far.path)
          fields.add(key)
          if (seen.has(key)) continue
          seen.add(key)
          queue.push({ hopId: farHop, channel: link.channel, path: far.path })
        }
      }
    }
  }

  return { fields, links }
}

/** Screen-reader / status-bar summary of a lineage result. */
export function describeLineage(doc: MappingDoc, seed: Seed, lineage: Lineage): string {
  const hopsTouched = new Set<string>()
  for (const key of lineage.fields) hopsTouched.add(key.split('::')[0])
  const seedKey = fieldKey(seed.hopId, seed.channel, seed.path)
  const others = lineage.fields.size - (lineage.fields.has(seedKey) ? 1 : 0)
  const hopName = doc.hops.find((h) => h.id === seed.hopId)?.title ?? seed.hopId
  const leaf = seed.path.split('/').pop()

  if (others === 0) {
    return `${leaf} in ${hopName} is not mapped to any other system.`
  }
  return `${leaf} in ${hopName} maps to ${others} field${others === 1 ? '' : 's'} across ${hopsTouched.size} systems.`
}
