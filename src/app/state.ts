import { channelsFor, type Channel, type Direction, type MappingDoc, type ResponseCase } from '../core/types'
import { channelFieldCounts, collapsibleKeys } from '../core/tree'

/**
 * Everything the workspace shows, as one value.
 *
 * Held in a reducer rather than a dozen `useState`s so every transition is a
 * named, testable action — and so the S5 editor can snapshot this for
 * undo/redo without touching a component.
 */
export type ViewState = {
  /** Held by value, not as an index into the fixtures: S3 opens files from disk. */
  doc: MappingDoc
  direction: Direction
  responseCase: ResponseCase
  channel: Channel
  filter: string
  /** Field keys whose children are hidden. */
  collapsed: ReadonlySet<string>
  selected: Selection | null
}

/** A traced field. The channel is implied by `ViewState.channel`. */
export type Selection = { hopId: string; path: string }

export type Action =
  | { type: 'openDoc'; doc: MappingDoc }
  | { type: 'pickScope'; direction: Direction; responseCase: ResponseCase }
  | { type: 'pickChannel'; channel: Channel }
  | { type: 'setFilter'; filter: string }
  | { type: 'toggleCollapsed'; key: string }
  | { type: 'toggleCollapseAll' }
  /** Selecting the already-selected field clears it — the mouse path to "untrace". */
  | { type: 'select'; hopId: string; path: string }
  | { type: 'clearSelection' }

export function initialState(doc: MappingDoc): ViewState {
  return {
    doc,
    direction: 'request',
    responseCase: 'positive',
    channel: 'request.payload',
    filter: '',
    collapsed: new Set(),
    selected: null,
  }
}

export function reduce(state: ViewState, action: Action): ViewState {
  switch (action.type) {
    case 'openDoc':
      // Keys and selections are scoped to a document, so none survive the
      // switch. The filter does: it is the user's search, not document state.
      return { ...initialState(action.doc), filter: state.filter }

    case 'pickScope': {
      const counts = channelFieldCounts(state.doc)
      const candidates = channelsFor(action.direction, action.responseCase)
      const first = candidates.find((c) => (counts.get(c.id) ?? 0) > 0) ?? candidates[0]
      const scoped = { ...state, direction: action.direction, responseCase: action.responseCase }
      return first ? reduce(scoped, { type: 'pickChannel', channel: first.id }) : scoped
    }

    case 'pickChannel':
      // A selection names a field in one channel; it means nothing in another.
      return { ...state, channel: action.channel, selected: null }

    case 'setFilter':
      return { ...state, filter: action.filter }

    case 'toggleCollapsed': {
      const collapsed = new Set(state.collapsed)
      if (collapsed.has(action.key)) collapsed.delete(action.key)
      else collapsed.add(action.key)
      return { ...state, collapsed }
    }

    case 'toggleCollapseAll':
      return {
        ...state,
        collapsed: allCollapsed(state) ? new Set() : new Set(collapsibleKeys(state.doc, state.channel)),
      }

    case 'select': {
      const { hopId, path } = action
      const same = state.selected?.hopId === hopId && state.selected.path === path
      return { ...state, selected: same ? null : { hopId, path } }
    }

    case 'clearSelection':
      return { ...state, selected: null }
  }
}

/** Whether every collapsible field in the current channel is collapsed. False when there are none. */
export function allCollapsed(state: ViewState): boolean {
  const keys = collapsibleKeys(state.doc, state.channel)
  return keys.length > 0 && keys.every((k) => state.collapsed.has(k))
}
