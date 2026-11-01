import { describe, expect, it } from 'vitest'
import { computeLineage, describeLineage } from './lineage'
import { fieldKey } from '../../core/types'
import { customerOnboarding as doc } from '../../fixtures/customerOnboarding'
import { orchestratedFanout as fanout } from '../../fixtures/orchestratedFanout'

const keys = (paths: [string, string][]) => paths.map(([hop, path]) => fieldKey(hop, 'request.payload', path))

describe('computeLineage', () => {
  it('traces a leaf field across all five hops', () => {
    const lineage = computeLineage(doc, { hopId: 'crm', channel: 'request.payload', path: 'firstName' })

    expect([...lineage.fields].sort()).toEqual(
      keys([
        ['crm', 'firstName'],
        ['eapi', 'firstName'],
        ['papi', 'firstName'],
        ['sapi', 'firstName'],
        ['billingsys', 'FIRSTNAME'],
      ]).sort(),
    )
  })

  it('traces backwards from the provider to the consumer', () => {
    const lineage = computeLineage(doc, {
      hopId: 'billingsys',
      channel: 'request.payload',
      path: 'POSTAL',
    })

    expect(lineage.fields).toContain(fieldKey('crm', 'request.payload', 'addresses/postalCode'))
    expect(lineage.links).toContain('sapi-billingsys-POSTAL')
  })

  it('renames across a hop boundary', () => {
    const lineage = computeLineage(doc, {
      hopId: 'sapi',
      channel: 'request.payload',
      path: 'contactInformation/emailAddresses/email',
    })

    expect(lineage.fields).toContain(fieldKey('billingsys', 'request.payload', 'EMAIL'))
  })

  it('includes descendant flows when a parent node is selected', () => {
    const lineage = computeLineage(doc, { hopId: 'crm', channel: 'request.payload', path: 'addresses' })

    expect(lineage.fields).toContain(fieldKey('billingsys', 'request.payload', 'STREET'))
    expect(lineage.fields).toContain(fieldKey('billingsys', 'request.payload', 'CITY'))
    // Nothing from a sibling subtree.
    expect(lineage.fields).not.toContain(fieldKey('billingsys', 'request.payload', 'EMAIL'))
  })

  it('does not leak into sibling flows that share a target hop', () => {
    const lineage = computeLineage(doc, { hopId: 'crm', channel: 'request.payload', path: 'lastName' })

    expect(lineage.fields).not.toContain(fieldKey('crm', 'request.payload', 'firstName'))
    expect(lineage.fields.size).toBe(5)
  })

  it('reports an unmapped field as isolated', () => {
    const lineage = computeLineage(doc, {
      hopId: 'eapi',
      channel: 'request.headers',
      path: 'JMSMessageID',
    })

    expect(lineage.fields.size).toBe(1)
    expect(lineage.links.size).toBe(0)
  })

  it('follows conditional response signalling', () => {
    const lineage = computeLineage(doc, { hopId: 'sapi', channel: 'response.headers', path: 'Status' })

    expect(lineage.fields).toContain(fieldKey('eapi', 'response.headers', 'ACK'))
    expect(lineage.links).toContain('papi-eapi-ack')
  })

  it('stays within its channel', () => {
    const lineage = computeLineage(doc, { hopId: 'sapi', channel: 'response.error.headers', path: 'Status' })

    expect(lineage.fields).toContain(fieldKey('eapi', 'response.error.headers', 'NACK'))
    expect(lineage.fields).not.toContain(fieldKey('eapi', 'response.headers', 'ACK'))
  })
})

describe('describeLineage', () => {
  it('summarises a multi-hop flow', () => {
    const seed = { hopId: 'crm' as const, channel: 'request.payload' as const, path: 'firstName' }
    const text = describeLineage(doc, seed, computeLineage(doc, seed))

    expect(text).toBe('firstName in CRM (consumer) maps to 4 fields across 5 systems.')
  })

  it('calls out an unmapped field', () => {
    const seed = { hopId: 'eapi' as const, channel: 'request.headers' as const, path: 'JMSMessageID' }
    const text = describeLineage(doc, seed, computeLineage(doc, seed))

    expect(text).toBe('JMSMessageID in Mulesoft experience API is not mapped to any other system.')
  })
})

describe('computeLineage across a fan-out', () => {
  it('follows one field down a single branch and not the other', () => {
    // phoneNumber leaves via the billing branch. System B must stay dark, or the
    // trace tells the architect a lie about where personal data goes.
    const lineage = computeLineage(fanout, {
      hopId: 'systemA',
      channel: 'request.payload',
      path: 'customer/phoneNumber',
    })

    expect(lineage.fields).toContain(fieldKey('billingAdapter', 'request.payload', 'account/contactPhone'))
    expect(lineage.fields).toContain(fieldKey('systemC', 'request.payload', 'ACCT/PHONE'))
    expect([...lineage.fields].filter((k) => k.startsWith('systemB::'))).toEqual([])
    expect([...lineage.fields].filter((k) => k.startsWith('partyAdapter::'))).toEqual([])
  })

  it('lights up every branch a header is propagated to', () => {
    const lineage = computeLineage(fanout, {
      hopId: 'composition',
      channel: 'request.headers',
      path: 'x-correlation-id',
    })

    expect([...lineage.fields].sort()).toEqual(
      [
        fieldKey('channel', 'request.headers', 'x-correlation-id'),
        fieldKey('composition', 'request.headers', 'x-correlation-id'),
        fieldKey('partyAdapter', 'request.headers', 'x-correlation-id'),
        fieldKey('billingAdapter', 'request.headers', 'x-correlation-id'),
        fieldKey('systemB', 'request.headers', 'X-Corr-Id'),
      ].sort(),
    )
  })

  it('traces a composed field back into both branches that write it', () => {
    const lineage = computeLineage(fanout, {
      hopId: 'composition',
      channel: 'response.payload',
      path: 'result/state',
    })

    expect(lineage.fields).toContain(fieldKey('partyAdapter', 'response.payload', 'party/status'))
    expect(lineage.fields).toContain(fieldKey('billingAdapter', 'response.payload', 'account/status'))
    expect(lineage.fields).toContain(fieldKey('systemB', 'response.payload', 'PARTY_REC/STATUS'))
    expect(lineage.fields).toContain(fieldKey('systemC', 'response.payload', 'ACCT/RC'))
    // and forward to the consumer
    expect(lineage.fields).toContain(fieldKey('systemA', 'response.payload', 'onboarding/state'))
  })

  it('counts every system a fanned-out field reaches in its summary', () => {
    const seed = { hopId: 'composition', channel: 'request.headers' as const, path: 'x-correlation-id' }
    const lineage = computeLineage(fanout, seed)

    expect(describeLineage(fanout, seed, lineage)).toBe(
      'x-correlation-id in Composed Service maps to 4 fields across 5 systems.',
    )
  })
})
