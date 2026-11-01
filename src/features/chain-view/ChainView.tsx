import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Channel, MappingDoc } from '../../core/types'
import type { Lineage } from '../lineage'
import { layerHops, paneOrder, stageIndex } from '../../core/graph'
import { HopPane } from './HopPane'
import { Ribbons } from './Ribbons'
import { ancestorPaths } from '../../core/tree'
import { fieldKey } from '../../core/types'
import './chain-view.css'

export type Geometry = {
  /** field key -> vertical centre and owning pane, in content coordinates */
  rows: Map<string, { y: number; paneIndex: number }>
  panes: { left: number; right: number }[]
  width: number
  height: number
}

const EMPTY_GEOMETRY: Geometry = { rows: new Map(), panes: [], width: 0, height: 0 }

type Props = {
  doc: MappingDoc
  channel: Channel
  filter: string
  collapsed: ReadonlySet<string>
  onToggle: (key: string) => void
  selected: string | null
  lineage: Lineage
  onSelect: (hopId: string, path: string) => void
}

/**
 * The chain: one column per stage of the call graph, separated by gutters that
 * the mapping ribbons are drawn into.
 *
 * A column holds *one or more* panes. An orchestrator that fans out to several
 * providers puts them all in the same column, stacked — which is why column
 * position comes from `layerHops` and never from `doc.hops` order.
 *
 * Panes share a single scroll container so every row sits in one coordinate
 * space — that is what lets the ribbons be a single SVG overlay rather than
 * per-gutter bookkeeping, and it sync-scrolls the panes for free (Meld and
 * DataWeave both do this).
 */
export function ChainView(props: Props) {
  const { doc, channel, filter, collapsed, onToggle, selected, lineage, onSelect } = props

  const contentRef = useRef<HTMLDivElement | null>(null)
  const rowEls = useRef(new Map<string, HTMLElement>())
  const paneEls = useRef(new Map<number, HTMLElement>())
  const [geometry, setGeometry] = useState<Geometry>(EMPTY_GEOMETRY)

  const stages = useMemo(() => layerHops(doc), [doc])
  const stageOf = useMemo(() => stageIndex(stages), [stages])
  // Pane index is stage-major, not `doc.hops` order: two hops can share a
  // column, so each needs its own slot in the measured geometry.
  const paneIndexOf = useMemo(
    () => new Map(paneOrder(stages).map((hop, index) => [hop.id, index])),
    [stages],
  )

  const registerRow = useCallback((key: string, el: HTMLElement | null) => {
    if (el) rowEls.current.set(key, el)
    else rowEls.current.delete(key)
  }, [])

  const registerPane = useCallback((index: number, el: HTMLElement | null) => {
    if (el) paneEls.current.set(index, el)
    else paneEls.current.delete(index)
  }, [])

  const measure = useCallback(() => {
    const content = contentRef.current
    if (!content) return
    const base = content.getBoundingClientRect()

    const panes: { left: number; right: number }[] = []
    for (const [index, el] of paneEls.current) {
      const r = el.getBoundingClientRect()
      panes[index] = { left: r.left - base.left, right: r.right - base.left }
    }

    const rows = new Map<string, { y: number; paneIndex: number }>()
    for (const [key, el] of rowEls.current) {
      const r = el.getBoundingClientRect()
      const paneIndex = Number(el.dataset.paneIndex)
      rows.set(key, { y: r.top - base.top + r.height / 2, paneIndex })
    }

    // offsetWidth/Height, not scrollWidth/Height: the overlay is an absolutely
    // positioned child, so sizing it from scroll extent feeds back into itself.
    setGeometry({ rows, panes, width: content.offsetWidth, height: content.offsetHeight })
  }, [])

  // Rows mount and unmount as panes expand, collapse and filter, so remeasure
  // after every render that could move something.
  useEffect(measure, [measure, doc, channel, filter, collapsed])

  useEffect(() => {
    const content = contentRef.current
    if (!content || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(content)
    return () => observer.disconnect()
  }, [measure])

  /**
   * A ribbon endpoint whose row is hidden (collapsed parent, filtered out)
   * snaps to its nearest visible ancestor so the connection is still shown,
   * just at lower resolution.
   */
  const resolveEndpoint = useCallback(
    (hopId: string, path: string) => {
      const direct = geometry.rows.get(fieldKey(hopId, channel, path))
      if (direct) return direct
      for (const ancestor of ancestorPaths(path).reverse()) {
        const hit = geometry.rows.get(fieldKey(hopId, channel, ancestor))
        if (hit) return hit
      }
      return undefined
    },
    [geometry, channel],
  )

  return (
    <div className="chain" role="group" aria-label="Mapping chain">
      <div className="chain__content">
        {/* Unpadded layer: the ribbon overlay is sized from this element, so any
            padding here would offset the SVG from its own coordinate space. */}
        <div
          className="chain__layer"
          ref={contentRef}
          style={{ '--stages': stages.length } as React.CSSProperties}
        >
          {stages.map((stage) => (
            <Fragment key={stage.index}>
              {stage.index > 0 && <div className="gutter" aria-hidden="true" />}
              {/* A column, not a pane. One entry for a plain hop, several when an
                  orchestrator fans out into this stage. */}
              <div className="stack">
                {stage.hops.map((hop) => (
                  <HopPane
                    key={hop.id}
                    hop={hop}
                    paneIndex={paneIndexOf.get(hop.id)!}
                    channel={channel}
                    filter={filter}
                    collapsed={collapsed}
                    onToggle={onToggle}
                    selected={selected}
                    lineage={lineage}
                    onSelect={onSelect}
                    registerRow={registerRow}
                    registerPane={registerPane}
                  />
                ))}
              </div>
            </Fragment>
          ))}
          <Ribbons
            doc={doc}
            channel={channel}
            geometry={geometry}
            lineage={lineage}
            paneIndexOf={paneIndexOf}
            stageOf={stageOf}
            resolveEndpoint={resolveEndpoint}
            dimUnrelated={selected !== null}
          />
        </div>
      </div>
    </div>
  )
}
