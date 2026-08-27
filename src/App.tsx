import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CHANNELS,
  channelsFor,
  DIRECTIONS,
  fieldKey,
  RESPONSE_CASES,
  type Channel,
  type Direction,
  type FieldNode,
  type ResponseCase,
} from './domain/types'
import { computeLineage, describeLineage, EMPTY_LINEAGE } from './domain/lineage'
import { THEMES } from './domain/theme'
import { customerOnboarding } from './fixtures/customerOnboarding'
import { orchestratedFanout } from './fixtures/orchestratedFanout'
import { ChainView } from './ui/ChainView'
import { Inspector } from './ui/Inspector'
import { useTheme } from './ui/useTheme'

type Selection = { hopId: string; path: string }

/** Bundled read-only fixtures. The second one is the orchestrator fan-out case. */
const DOCS = [
  { label: 'Linear chain', doc: customerOnboarding },
  { label: 'Orchestrated fan-out', doc: orchestratedFanout },
]

function countFields(nodes: FieldNode[] | undefined): number {
  if (!nodes) return 0
  return nodes.reduce((total, node) => total + 1 + countFields(node.children), 0)
}

export function App() {
  const [docIndex, setDocIndex] = useState(0)
  const [direction, setDirection] = useState<Direction>('request')
  const [responseCase, setResponseCase] = useState<ResponseCase>('positive')
  const [channel, setChannel] = useState<Channel>('request.payload')
  const [filter, setFilter] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [selected, setSelected] = useState<Selection | null>(null)
  const [theme, setTheme] = useTheme()
  const filterRef = useRef<HTMLInputElement | null>(null)

  const doc = DOCS[docIndex].doc

  /** Field counts per channel, so empty channels can be disabled rather than shown blank. */
  const channelCounts = useMemo(() => {
    const counts = new Map<Channel, number>()
    for (const { id } of CHANNELS) {
      counts.set(
        id,
        doc.hops.reduce((total, hop) => total + countFields(hop.channels[id]), 0),
      )
    }
    return counts
  }, [doc])

  const lineage = useMemo(
    () => (selected ? computeLineage(doc, { ...selected, channel }) : EMPTY_LINEAGE),
    [doc, selected, channel],
  )

  const status = selected
    ? describeLineage(doc, { ...selected, channel }, lineage)
    : 'No field selected.'

  const onSelect = useCallback((hopId: string, path: string) => {
    setSelected((current) =>
      current?.hopId === hopId && current.path === path ? null : { hopId, path },
    )
  }, [])

  const onToggle = useCallback((key: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  /** Every collapsible key in the current channel — for collapse-all. */
  const collapsibleKeys = useMemo(() => {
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
  }, [doc, channel])

  const allCollapsed = collapsibleKeys.length > 0 && collapsibleKeys.every((k) => collapsed.has(k))

  // Selecting a different channel invalidates a selection made in another one.
  const pickChannel = (next: Channel) => {
    setChannel(next)
    setSelected(null)
  }

  /** Move to a direction/case, landing on its first channel that has fields. */
  const pickScope = (nextDirection: Direction, nextCase: ResponseCase) => {
    setDirection(nextDirection)
    setResponseCase(nextCase)
    const candidates = channelsFor(nextDirection, nextCase)
    const first = candidates.find((c) => (channelCounts.get(c.id) ?? 0) > 0) ?? candidates[0]
    if (first) pickChannel(first.id)
  }

  /** Switching document invalidates every selection made against the old one. */
  const pickDoc = (index: number) => {
    setDocIndex(index)
    setSelected(null)
    setCollapsed(new Set())
    setDirection('request')
    setResponseCase('positive')
    setChannel('request.payload')
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null)
      if (event.key === '/' && document.activeElement !== filterRef.current) {
        event.preventDefault()
        filterRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const visibleChannels = channelsFor(direction, responseCase)

  /** Field count across every channel in a response case, for its tab badge. */
  const caseCount = (c: ResponseCase) =>
    channelsFor('response', c).reduce((total, ch) => total + (channelCounts.get(ch.id) ?? 0), 0)

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar__identity">
          <h1>{doc.name}</h1>
          <p>{doc.description}</p>
        </div>

        <div className="topbar__controls">
          <div className="segmented" role="group" aria-label="Mapping document">
            {DOCS.map((entry, index) => (
              <button
                key={entry.label}
                type="button"
                className={
                  index === docIndex ? 'segmented__button segmented__button--on' : 'segmented__button'
                }
                aria-pressed={index === docIndex}
                onClick={() => pickDoc(index)}
              >
                {entry.label}
              </button>
            ))}
          </div>

          {/* Three levels, breadcrumbed: direction › response case › channel.
              Error is a case of a response, so it only appears under Response. */}
          <div className="scope">
            <div className="segmented" role="group" aria-label="Message direction">
              {DIRECTIONS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={
                    d.id === direction ? 'segmented__button segmented__button--on' : 'segmented__button'
                  }
                  aria-pressed={d.id === direction}
                  onClick={() => pickScope(d.id, responseCase)}
                >
                  {d.label}
                </button>
              ))}
            </div>

            {direction === 'response' && (
              <>
                <span className="scope__crumb" aria-hidden="true">
                  ›
                </span>
                <div className="segmented" role="group" aria-label="Response case">
                  {RESPONSE_CASES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={
                        c.id === responseCase
                          ? 'segmented__button segmented__button--on'
                          : 'segmented__button'
                      }
                      aria-pressed={c.id === responseCase}
                      onClick={() => pickScope('response', c.id)}
                    >
                      {c.label}
                      <span className="segmented__count">{caseCount(c.id)}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            <span className="scope__crumb" aria-hidden="true">
              ›
            </span>
            <div className="segmented" role="group" aria-label="Channel">
              {visibleChannels.map((c) => {
                const count = channelCounts.get(c.id) ?? 0
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={
                      c.id === channel ? 'segmented__button segmented__button--on' : 'segmented__button'
                    }
                    aria-pressed={c.id === channel}
                    disabled={count === 0}
                    title={count === 0 ? 'Not declared on any system' : undefined}
                    onClick={() => pickChannel(c.id)}
                  >
                    {c.label}
                    <span className="segmented__count">{count}</span>
                  </button>
                )
              })}
            </div>
          </div>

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
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </div>

          <button
            type="button"
            className="button"
            onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(collapsibleKeys))}
          >
            {allCollapsed ? 'Expand all' : 'Collapse all'}
          </button>

          <button type="button" className="button" onClick={() => setSelected(null)} disabled={!selected}>
            Clear trace
          </button>

          <div className="segmented" role="group" aria-label="Colour theme">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={
                  t.id === theme ? 'segmented__button segmented__button--on' : 'segmented__button'
                }
                aria-pressed={t.id === theme}
                onClick={() => setTheme(t.id)}
              >
                <span aria-hidden="true">{t.id === 'dark' ? '●' : '○'}</span>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="workspace">
        <ChainView
          doc={doc}
          channel={channel}
          filter={filter}
          collapsed={collapsed}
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
