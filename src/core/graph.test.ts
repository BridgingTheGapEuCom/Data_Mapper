import { describe, expect, it } from 'vitest'
import { layerHops, paneOrder, stageIndex, validateGraph } from './graph'
import type { Call, Hop, MappingDoc } from './types'
import { customerOnboarding } from '../fixtures/customerOnboarding'
import { orchestratedFanout } from '../fixtures/orchestratedFanout'

const hop = (id: string): Hop => ({
  id,
  title: id,
  role: 'intermediary',
  interface: { logicalName: id, protocol: 'REST', mode: 'sync' },
  channels: {},
})

const docOf = (ids: string[], calls: [string, string][], links: MappingDoc['links'] = []): MappingDoc => ({
  apiVersion: 'dm/v1',
  kind: 'Mapping',
  name: 'test',
  hops: ids.map(hop),
  calls: calls.map(([from, to]): Call => ({ from, to })),
  links,
})

/** ids per stage, which is all the layout needs from `layerHops` */
const shape = (doc: MappingDoc) => layerHops(doc).map((s) => s.hops.map((h) => h.id))

describe('layerHops', () => {
  it('puts a plain chain one hop per stage', () => {
    const doc = docOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    )

    expect(shape(doc)).toEqual([['a'], ['b'], ['c']])
  })

  it('shares a stage between an orchestrator’s parallel callees', () => {
    // The picture: composition fans out to two adapters, each fronting a system.
    const doc = docOf(
      ['a', 'chan', 'comp', 'bAdapter', 'cAdapter', 'sysB', 'sysC'],
      [
        ['a', 'chan'],
        ['chan', 'comp'],
        ['comp', 'bAdapter'],
        ['comp', 'cAdapter'],
        ['bAdapter', 'sysB'],
        ['cAdapter', 'sysC'],
      ],
    )

    expect(shape(doc)).toEqual([['a'], ['chan'], ['comp'], ['bAdapter', 'cAdapter'], ['sysB', 'sysC']])
  })

  it('orders a stage so a branch stays on the same row as its caller', () => {
    // `hops` order deliberately interleaves the branches; the stage order must
    // still line sysB up under bAdapter, or the stacked columns read as crossed.
    const doc = docOf(
      ['comp', 'bAdapter', 'cAdapter', 'sysC', 'sysB'],
      [
        ['comp', 'bAdapter'],
        ['comp', 'cAdapter'],
        ['bAdapter', 'sysB'],
        ['cAdapter', 'sysC'],
      ],
    )

    expect(shape(doc)).toEqual([['comp'], ['bAdapter', 'cAdapter'], ['sysB', 'sysC']])
  })

  it('pushes a hop to its longest path so no call skips a stage', () => {
    // d is called by both a (depth 0) and c (depth 2) — it belongs after c.
    const doc = docOf(
      ['a', 'b', 'c', 'd'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'd'],
        ['a', 'd'],
      ],
    )

    expect(shape(doc)).toEqual([['a'], ['b'], ['c'], ['d']])
  })

  it('keeps a hop with no calls at stage 0 rather than dropping it', () => {
    expect(shape(docOf(['a', 'orphan'], []))).toEqual([['a', 'orphan']])
  })

  it('throws on a cycle instead of looping', () => {
    const doc = docOf(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    )

    expect(() => layerHops(doc)).toThrow(/cycle/i)
  })
})

describe('stageIndex and paneOrder', () => {
  const doc = docOf(
    ['comp', 'bAdapter', 'cAdapter'],
    [
      ['comp', 'bAdapter'],
      ['comp', 'cAdapter'],
    ],
  )

  it('maps every hop to its stage', () => {
    expect(stageIndex(layerHops(doc))).toEqual(
      new Map([
        ['comp', 0],
        ['bAdapter', 1],
        ['cAdapter', 1],
      ]),
    )
  })

  it('flattens stage-major so pane indices are unique across a shared column', () => {
    expect(paneOrder(layerHops(doc)).map((h) => h.id)).toEqual(['comp', 'bAdapter', 'cAdapter'])
  })
})

describe('validateGraph', () => {
  const link = (fromHop: string, toHop: string): MappingDoc['links'][number] => ({
    id: `${fromHop}-${toHop}`,
    fromHop,
    toHop,
    channel: 'request.payload',
    from: [{ path: 'x' }],
    to: { path: 'y' },
    targeting: 'one-to-one',
  })

  it('passes a well-formed fan-out', () => {
    const doc = docOf(
      ['comp', 'bAdapter', 'cAdapter'],
      [
        ['comp', 'bAdapter'],
        ['comp', 'cAdapter'],
      ],
      [link('comp', 'bAdapter'), link('cAdapter', 'comp')],
    )

    expect(validateGraph(doc)).toEqual([])
  })

  it('reports a call to an unknown hop', () => {
    expect(validateGraph(docOf(['a'], [['a', 'ghost']]))).toEqual([
      'Call a → ghost references an unknown hop.',
    ])
  })

  it('reports a self-call', () => {
    expect(validateGraph(docOf(['a'], [['a', 'a']]))).toContain('Call a → a is a self-call.')
  })

  it('reports a duplicate call', () => {
    const issues = validateGraph(
      docOf(
        ['a', 'b'],
        [
          ['a', 'b'],
          ['a', 'b'],
        ],
      ),
    )

    expect(issues).toContain('Call a → b is declared more than once.')
  })

  it('reports a link between hops that never call each other', () => {
    const doc = docOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
      [link('a', 'c')],
    )

    expect(validateGraph(doc)).toContain('Link a-c maps between a and c, which do not call each other.')
  })

  it('reports a link that skips a stage', () => {
    // a → c is a declared call, but longest-path layering puts c two stages on,
    // so the link would be drawn across b's column.
    const doc = docOf(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['a', 'c'],
      ],
      [link('a', 'c')],
    )

    expect(validateGraph(doc)).toContain('Link a-c spans stages 0 and 2, which are not adjacent.')
  })

  it('reports a cycle rather than throwing', () => {
    const doc = docOf(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    )

    expect(validateGraph(doc)[0]).toMatch(/cycle/i)
  })
})

describe('shipped fixtures', () => {
  it('the linear chain is structurally sound and one hop per column', () => {
    expect(validateGraph(customerOnboarding)).toEqual([])
    expect(shape(customerOnboarding)).toEqual([['crm'], ['eapi'], ['papi'], ['sapi'], ['billingsys']])
  })

  it('the orchestrator fixture is sound and doubles up columns four and five', () => {
    expect(validateGraph(orchestratedFanout)).toEqual([])
    expect(shape(orchestratedFanout)).toEqual([
      ['systemA'],
      ['channel'],
      ['composition'],
      ['partyAdapter', 'billingAdapter'],
      ['systemB', 'systemC'],
    ])
  })
})
