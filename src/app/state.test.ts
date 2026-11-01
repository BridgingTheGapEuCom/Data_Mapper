import { describe, expect, it } from 'vitest'
import { allCollapsed, initialState, reduce, type ViewState } from './state'
import { channelFieldCounts, collapsibleKeys } from '../core/tree'
import { customerOnboarding } from '../fixtures/customerOnboarding'
import { orchestratedFanout } from '../fixtures/orchestratedFanout'

const start = (): ViewState => initialState(customerOnboarding)

describe('initial state', () => {
  it('opens on the request payload with nothing selected, collapsed or filtered', () => {
    const state = start()

    expect(state.channel).toBe('request.payload')
    expect(state.direction).toBe('request')
    expect(state.responseCase).toBe('positive')
    expect(state.selected).toBeNull()
    expect(state.collapsed.size).toBe(0)
    expect(state.filter).toBe('')
  })
})

describe('selection', () => {
  it('selects a field', () => {
    const state = reduce(start(), { type: 'select', hopId: 'crm', path: 'addresses' })

    expect(state.selected).toEqual({ hopId: 'crm', path: 'addresses' })
  })

  // Clicking the traced field again is how a mouse user clears the trace.
  it('clears the selection when the same field is selected again', () => {
    const once = reduce(start(), { type: 'select', hopId: 'crm', path: 'addresses' })
    const twice = reduce(once, { type: 'select', hopId: 'crm', path: 'addresses' })

    expect(twice.selected).toBeNull()
  })

  it('moves the selection when a different field is selected', () => {
    const once = reduce(start(), { type: 'select', hopId: 'crm', path: 'addresses' })
    const moved = reduce(once, { type: 'select', hopId: 'billingsys', path: 'POSTAL' })

    expect(moved.selected).toEqual({ hopId: 'billingsys', path: 'POSTAL' })
  })

  it('clears the selection on request', () => {
    const selected = reduce(start(), { type: 'select', hopId: 'crm', path: 'addresses' })

    expect(reduce(selected, { type: 'clearSelection' }).selected).toBeNull()
  })
})

describe('channel and scope', () => {
  // A selection is a field in one channel; it means nothing in another.
  it('drops the selection when the channel changes', () => {
    const selected = reduce(start(), { type: 'select', hopId: 'crm', path: 'addresses' })
    const moved = reduce(selected, { type: 'pickChannel', channel: 'request.headers' })

    expect(moved.channel).toBe('request.headers')
    expect(moved.selected).toBeNull()
  })

  it('lands a new scope on its first channel that has fields', () => {
    const counts = channelFieldCounts(customerOnboarding)
    const state = reduce(start(), { type: 'pickScope', direction: 'response', responseCase: 'error' })

    expect(state.direction).toBe('response')
    expect(state.responseCase).toBe('error')
    expect(state.channel.startsWith('response.error.')).toBe(true)
    expect(counts.get(state.channel)).toBeGreaterThan(0)
  })

  it('keeps the chosen response case while switching to request and back', () => {
    const error = reduce(start(), { type: 'pickScope', direction: 'response', responseCase: 'error' })
    const request = reduce(error, {
      type: 'pickScope',
      direction: 'request',
      responseCase: error.responseCase,
    })

    expect(request.channel.startsWith('request.')).toBe(true)
    expect(request.responseCase).toBe('error')
  })
})

describe('collapse', () => {
  it('toggles one field open and shut', () => {
    const key = 'crm::request.payload::addresses'
    const shut = reduce(start(), { type: 'toggleCollapsed', key })
    const open = reduce(shut, { type: 'toggleCollapsed', key })

    expect(shut.collapsed.has(key)).toBe(true)
    expect(open.collapsed.has(key)).toBe(false)
  })

  it('collapses everything in the channel, then expands everything', () => {
    const collapsedAll = reduce(start(), { type: 'toggleCollapseAll' })

    expect(allCollapsed(collapsedAll)).toBe(true)
    expect([...collapsedAll.collapsed]).toEqual(collapsibleKeys(customerOnboarding, 'request.payload'))

    const expandedAll = reduce(collapsedAll, { type: 'toggleCollapseAll' })
    expect(expandedAll.collapsed.size).toBe(0)
  })

  // Partly collapsed reads as "not all collapsed", so the button offers Collapse all.
  it('collapses everything when only some fields are collapsed', () => {
    const [first] = collapsibleKeys(customerOnboarding, 'request.payload')
    const partly = reduce(start(), { type: 'toggleCollapsed', key: first })

    expect(allCollapsed(partly)).toBe(false)
    expect(allCollapsed(reduce(partly, { type: 'toggleCollapseAll' }))).toBe(true)
  })
})

describe('filter', () => {
  it('stores the filter text as typed', () => {
    expect(reduce(start(), { type: 'setFilter', filter: 'postal' }).filter).toBe('postal')
  })
})

describe('opening a document', () => {
  // Every key and selection is scoped to a document; none survive a switch.
  it('resets selection, collapse state and scope', () => {
    let state = start()
    state = reduce(state, { type: 'pickScope', direction: 'response', responseCase: 'error' })
    state = reduce(state, { type: 'toggleCollapseAll' })
    state = reduce(state, { type: 'select', hopId: 'crm', path: 'addresses' })

    const opened = reduce(state, { type: 'openDoc', doc: orchestratedFanout })

    expect(opened.doc).toBe(orchestratedFanout)
    expect(opened).toEqual({ ...initialState(orchestratedFanout), filter: state.filter })
  })
})
