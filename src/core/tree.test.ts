import { describe, expect, it } from 'vitest'
import { channelFieldCounts, collapsibleKeys, countFields } from './tree'
import type { FieldNode, Hop, MappingDoc } from './types'

const one = { min: 1, max: 1 } as const
const leaf = (name: string): FieldNode => ({ name, type: 'String', cardinality: one })
const group = (name: string, children: FieldNode[]): FieldNode => ({
  name,
  type: 'Object',
  cardinality: one,
  children,
})

const hop = (id: string, channels: Hop['channels']): Hop => ({
  id,
  title: id,
  role: 'intermediary',
  interface: { logicalName: id, protocol: 'REST', mode: 'sync' },
  channels,
})

const doc: MappingDoc = {
  apiVersion: 'dm/v1',
  kind: 'Mapping',
  name: 'tree helpers',
  hops: [
    hop('a', {
      'request.payload': [group('customer', [leaf('id'), group('address', [leaf('city')])])],
      'request.headers': [leaf('x-correlation-id')],
    }),
    hop('b', { 'request.payload': [leaf('customerId')] }),
  ],
  calls: [{ from: 'a', to: 'b' }],
  links: [],
}

describe('countFields', () => {
  it('counts every node in the tree, parents included', () => {
    expect(countFields(doc.hops[0].channels['request.payload'])).toBe(4)
  })

  it('treats an undeclared channel as empty', () => {
    expect(countFields(undefined)).toBe(0)
  })
})

describe('channelFieldCounts', () => {
  it('sums each channel across every hop', () => {
    const counts = channelFieldCounts(doc)

    expect(counts.get('request.payload')).toBe(5)
    expect(counts.get('request.headers')).toBe(1)
  })

  // Every channel needs an entry: the scope picker disables a tab on zero, and
  // a missing entry must not read as "unknown".
  it('reports zero for channels no hop declares', () => {
    expect(channelFieldCounts(doc).get('response.error.payload')).toBe(0)
  })
})

describe('collapsibleKeys', () => {
  it('lists every field with children, at any depth, keyed per hop and channel', () => {
    expect(collapsibleKeys(doc, 'request.payload')).toEqual([
      'a::request.payload::customer',
      'a::request.payload::customer/address',
    ])
  })

  it('returns nothing for a channel of leaves only', () => {
    expect(collapsibleKeys(doc, 'request.headers')).toEqual([])
  })
})
