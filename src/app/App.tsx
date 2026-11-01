import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import { fieldKey } from '../core/types'
import { channelFieldCounts } from '../core/tree'
import { ChainView } from '../features/chain-view'
import { Inspector } from '../features/inspector'
import { computeLineage, describeLineage, EMPTY_LINEAGE } from '../features/lineage'
import { ScopePicker } from '../features/scope'
import { ThemeToggle } from '../features/theme'
import { customerOnboarding } from '../fixtures/customerOnboarding'
import { orchestratedFanout } from '../fixtures/orchestratedFanout'
import { Segmented } from '../shared/Segmented'
import { allCollapsed, initialState, reduce } from './state'
import '../shared/controls.css'
import './app.css'

/** Bundled read-only fixtures. The second one is the orchestrator fan-out case. */
const DOCS = [
  { id: 'linear', label: 'Linear chain', doc: customerOnboarding },
  { id: 'fanout', label: 'Orchestrated fan-out', doc: orchestratedFanout },
] as const

/**
 * Composition root: owns the view state and wires features together. Logic
 * belongs in `state.ts` or a feature, not here.
 */
export function App() {
  const [state, dispatch] = useReducer(reduce, DOCS[0].doc, initialState)
  const { doc, channel, selected } = state
  const filterRef = useRef<HTMLInputElement | null>(null)

  const counts = useMemo(() => channelFieldCounts(doc), [doc])

  const lineage = useMemo(
    () => (selected ? computeLineage(doc, { ...selected, channel }) : EMPTY_LINEAGE),
    [doc, selected, channel],
  )

  const status = selected ? describeLineage(doc, { ...selected, channel }, lineage) : 'No field selected.'

  // Stable identities: ChainView and Inspector pass these deep into memoised rows.
  const onSelect = useCallback((hopId: string, path: string) => dispatch({ type: 'select', hopId, path }), [])
  const onToggle = useCallback((key: string) => dispatch({ type: 'toggleCollapsed', key }), [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dispatch({ type: 'clearSelection' })
      if (event.key === '/' && document.activeElement !== filterRef.current) {
        event.preventDefault()
        filterRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const docId = DOCS.find((entry) => entry.doc === doc)?.id ?? DOCS[0].id

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar__identity">
          <h1>{doc.name}</h1>
          <p>{doc.description}</p>
        </div>

        <div className="topbar__controls">
          <Segmented
            label="Mapping document"
            options={DOCS}
            value={docId}
            onChange={(id) => dispatch({ type: 'openDoc', doc: DOCS.find((entry) => entry.id === id)!.doc })}
          />

          <ScopePicker
            direction={state.direction}
            responseCase={state.responseCase}
            channel={channel}
            counts={counts}
            onPickScope={(direction, responseCase) =>
              dispatch({ type: 'pickScope', direction, responseCase })
            }
            onPickChannel={(next) => dispatch({ type: 'pickChannel', channel: next })}
          />

          <div className="field">
            <label className="sr-only" htmlFor="filter">
              Filter fields
            </label>
            <input
              id="filter"
              ref={filterRef}
              type="search"
              className="input"
              placeholder="Filter fields  ( / )"
              value={state.filter}
              onChange={(event) => dispatch({ type: 'setFilter', filter: event.target.value })}
            />
          </div>

          <button type="button" className="button" onClick={() => dispatch({ type: 'toggleCollapseAll' })}>
            {allCollapsed(state) ? 'Expand all' : 'Collapse all'}
          </button>

          <button
            type="button"
            className="button"
            onClick={() => dispatch({ type: 'clearSelection' })}
            disabled={!selected}
          >
            Clear trace
          </button>

          <ThemeToggle />
        </div>
      </header>

      <main className="workspace">
        <ChainView
          doc={doc}
          channel={channel}
          filter={state.filter}
          collapsed={state.collapsed}
          onToggle={onToggle}
          selected={selected ? fieldKey(selected.hopId, channel, selected.path) : null}
          lineage={lineage}
          onSelect={onSelect}
        />
        <Inspector doc={doc} channel={channel} selected={selected} lineage={lineage} onSelect={onSelect} />
      </main>

      <footer className="statusbar">
        <p className="statusbar__live" role="status" aria-live="polite">
          {status}
        </p>
        <p className="statusbar__hint">
          Arrows navigate a system · Enter traces · Tab moves between systems · Esc clears
        </p>
      </footer>
    </div>
  )
}
