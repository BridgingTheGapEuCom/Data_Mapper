import type { Hop, MappingDoc } from './types'

/**
 * Turning the call graph into columns.
 *
 * The spreadsheet could only draw a straight chain, so column position used to
 * be `hops` array order. That falls apart the moment a process API orchestrates:
 * it calls several providers, and those calls all belong in *one* column with
 * the callees stacked. So columns are derived here instead, and "adjacent hop" —
 * which the two-models-never-adjacent invariant depends on — gets a real
 * definition again.
 */

export type Stage = { index: number; hops: Hop[] }

type CallGraph = {
  /** hop id -> ids it calls */
  out: Map<string, string[]>
  /** hop id -> ids that call it */
  in: Map<string, string[]>
}

function callGraph(doc: MappingDoc): CallGraph {
  const out = new Map<string, string[]>()
  const inc = new Map<string, string[]>()
  for (const hop of doc.hops) {
    out.set(hop.id, [])
    inc.set(hop.id, [])
  }
  for (const call of doc.calls) {
    // Calls to unknown hops are a validation concern, not a layout one.
    out.get(call.from)?.push(call.to)
    if (out.has(call.from)) inc.get(call.to)?.push(call.from)
  }
  return { out, in: inc }
}

/**
 * Group hops into columns. A hop sits one stage past its *deepest* caller
 * (longest-path layering) so that no call ever points backwards or skips a
 * column — the property that lets ribbons stay inside a single gutter.
 *
 * Throws on a cycle; call `validateGraph` first if the document is untrusted.
 */
export function layerHops(doc: MappingDoc): Stage[] {
  const { in: inc } = callGraph(doc)
  const depth = new Map<string, number>()
  const visiting = new Set<string>()

  const depthOf = (id: string): number => {
    const cached = depth.get(id)
    if (cached !== undefined) return cached
    if (visiting.has(id)) throw new Error(`Call graph has a cycle through "${id}".`)
    visiting.add(id)
    const callers = inc.get(id) ?? []
    const d = callers.length === 0 ? 0 : Math.max(...callers.map(depthOf)) + 1
    visiting.delete(id)
    depth.set(id, d)
    return d
  }

  for (const hop of doc.hops) depthOf(hop.id)

  const byDepth = new Map<number, Hop[]>()
  for (const hop of doc.hops) {
    const d = depth.get(hop.id)!
    const bucket = byDepth.get(d)
    if (bucket) bucket.push(hop)
    else byDepth.set(d, [hop])
  }

  const deepest = Math.max(-1, ...byDepth.keys())
  const stages: Stage[] = []

  for (let index = 0; index <= deepest; index++) {
    let hops = byDepth.get(index) ?? []

    // Within a shared column, follow the callers' order in the previous column.
    // Without this, `sysC` can land above `sysB` while `bAdapter` sits above
    // `cAdapter`, and the stacked columns read as crossed wires.
    if (index > 0) {
      const callerRow = new Map(stages[index - 1].hops.map((h, row) => [h.id, row]))
      const rowOf = (h: Hop) => {
        const rows = (inc.get(h.id) ?? [])
          .map((caller) => callerRow.get(caller))
          .filter((row): row is number => row !== undefined)
        return rows.length === 0 ? Number.POSITIVE_INFINITY : Math.min(...rows)
      }
      // Decorate-sort-undecorate: keeps `hops` order as the tie-break, so an
      // author's ordering still wins between siblings of the same caller.
      hops = hops
        .map((h, i) => ({ h, row: rowOf(h), i }))
        .sort((a, b) => a.row - b.row || a.i - b.i)
        .map((entry) => entry.h)
    }

    stages.push({ index, hops })
  }

  return stages
}

/** hop id -> column, for deciding which gutter a ribbon belongs in. */
export function stageIndex(stages: Stage[]): Map<string, number> {
  const index = new Map<string, number>()
  for (const stage of stages) for (const hop of stage.hops) index.set(hop.id, stage.index)
  return index
}

/**
 * Hops flattened stage-major. Panes are measured by position, and two hops can
 * now share a column, so pane index has to come from here rather than from
 * `doc.hops`.
 */
export function paneOrder(stages: Stage[]): Hop[] {
  return stages.flatMap((stage) => stage.hops)
}

/**
 * Structural problems that would make the view lie. Returns human-readable
 * strings rather than throwing, so an importer can report all of them at once.
 */
export function validateGraph(doc: MappingDoc): string[] {
  const issues: string[] = []
  const known = new Set(doc.hops.map((h) => h.id))
  const seenCalls = new Set<string>()

  for (const call of doc.calls) {
    const label = `${call.from} → ${call.to}`
    if (!known.has(call.from) || !known.has(call.to)) {
      issues.push(`Call ${label} references an unknown hop.`)
      continue
    }
    if (call.from === call.to) issues.push(`Call ${label} is a self-call.`)
    const pair = `${call.from}::${call.to}`
    if (seenCalls.has(pair)) issues.push(`Call ${label} is declared more than once.`)
    seenCalls.add(pair)
  }

  let stages: Stage[]
  try {
    stages = layerHops(doc)
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error))
    return issues
  }

  const stageOf = stageIndex(stages)

  for (const link of doc.links) {
    // A link is a mapping across a call, in either direction: requests run
    // caller → callee, responses and errors run back.
    const called =
      seenCalls.has(`${link.fromHop}::${link.toHop}`) || seenCalls.has(`${link.toHop}::${link.fromHop}`)
    if (!called) {
      issues.push(
        `Link ${link.id} maps between ${link.fromHop} and ${link.toHop}, which do not call each other.`,
      )
      continue
    }

    const from = stageOf.get(link.fromHop)
    const to = stageOf.get(link.toHop)
    if (from === undefined || to === undefined) continue
    if (Math.abs(from - to) !== 1) {
      issues.push(`Link ${link.id} spans stages ${from} and ${to}, which are not adjacent.`)
    }
  }

  return issues
}
