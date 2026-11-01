import { useEffect, useMemo, useRef, useState } from 'react'
import {
  formatCardinality,
  isOptional,
  isRepeating,
  type Channel,
  type DataType,
  type Hop,
} from '../../core/types'
import { flatten, type Row } from '../../core/tree'
import type { Lineage } from '../lineage'
import '../../shared/marks.css'
import './hop-pane.css'

const TYPE_ABBREV: Record<DataType, string> = {
  String: 'str',
  Integer: 'int',
  Long: 'lng',
  Decimal: 'dec',
  Boolean: 'bool',
  Date: 'date',
  DateTime: 'dttm',
  Object: 'obj',
  Array: 'arr',
}

type Props = {
  hop: Hop
  paneIndex: number
  channel: Channel
  filter: string
  collapsed: ReadonlySet<string>
  onToggle: (key: string) => void
  selected: string | null
  lineage: Lineage
  onSelect: (hopId: string, path: string) => void
  registerRow: (key: string, el: HTMLElement | null) => void
  registerPane: (index: number, el: HTMLElement | null) => void
}

export function HopPane(props: Props) {
  const { hop, paneIndex, channel, filter, collapsed, onToggle, selected, lineage, onSelect } = props

  const rows = useMemo(
    () => flatten(hop.channels[channel] ?? [], { hopId: hop.id, channel, collapsed, filter }),
    [hop, channel, collapsed, filter],
  )

  // Roving tabindex: the tree is one tab stop, arrows move within it.
  const [focusedKey, setFocusedKey] = useState<string | null>(null)
  const shouldFocus = useRef(false)
  const rowEls = useRef(new Map<string, HTMLElement>())

  // Move focus in an effect rather than from the ref callback: callbacks only
  // fire on attach, which is not guaranteed for a row that was already mounted.
  useEffect(() => {
    if (!shouldFocus.current || !focusedKey) return
    shouldFocus.current = false
    rowEls.current.get(focusedKey)?.focus()
  }, [focusedKey])

  // A focused row that collapses or filters away leaves a stale key; it simply
  // fails to match, and the tab stop falls back to the first row.
  const activeIndex = Math.max(
    0,
    rows.findIndex((r) => r.key === focusedKey),
  )

  const move = (nextIndex: number) => {
    const next = rows[Math.min(rows.length - 1, Math.max(0, nextIndex))]
    if (!next) return
    shouldFocus.current = true
    setFocusedKey(next.key)
  }

  const onKeyDown = (event: React.KeyboardEvent, row: Row, index: number) => {
    switch (event.key) {
      case 'ArrowDown':
        move(index + 1)
        break
      case 'ArrowUp':
        move(index - 1)
        break
      case 'ArrowRight':
        if (row.hasChildren && !row.expanded) onToggle(row.key)
        else if (row.hasChildren) move(index + 1)
        else return
        break
      case 'ArrowLeft':
        if (row.hasChildren && row.expanded) {
          onToggle(row.key)
        } else {
          // Jump to the parent row, the standard tree behaviour for a leaf.
          const parentPath = row.path.split('/').slice(0, -1).join('/')
          const parentIndex = rows.findIndex((r) => r.path === parentPath)
          if (parentIndex >= 0) move(parentIndex)
          else return
        }
        break
      case 'Home':
        move(0)
        break
      case 'End':
        move(rows.length - 1)
        break
      case 'Enter':
      case ' ':
        onSelect(hop.id, row.path)
        break
      default:
        return
    }
    event.preventDefault()
  }

  const iface = hop.interface

  return (
    <section
      className="pane"
      aria-labelledby={`pane-${hop.id}`}
      ref={(el) => props.registerPane(paneIndex, el)}
    >
      <header className="pane__header">
        <h2 className="pane__title" id={`pane-${hop.id}`} title={hop.title}>
          {hop.title}
        </h2>
        <p className="pane__logical" title={iface.logicalName}>
          {iface.logicalName}
        </p>
        <p className="pane__iface">
          <span className="chip">{iface.protocol}</span>
          <span className="chip chip--quiet">{iface.mode}</span>
          {iface.method && <span className="chip chip--quiet">{iface.method}</span>}
        </p>
        {iface.uri && <p className="pane__uri">{iface.uri}</p>}
      </header>

      {rows.length === 0 ? (
        <p className="pane__empty">
          {filter ? 'No fields match the filter.' : 'No fields declared on this channel.'}
        </p>
      ) : (
        <div className="tree" role="tree" aria-label={`${hop.title} fields`}>
          {rows.map((row, index) => {
            const onFlow = lineage.fields.has(row.key)
            const isSelected = selected === row.key
            const optional = isOptional(row.node.cardinality)

            return (
              <div
                key={row.key}
                role="treeitem"
                tabIndex={index === activeIndex ? 0 : -1}
                aria-level={row.level + 1}
                aria-selected={isSelected}
                aria-expanded={row.hasChildren ? row.expanded : undefined}
                aria-current={onFlow ? 'true' : undefined}
                data-pane-index={paneIndex}
                ref={(el) => {
                  props.registerRow(row.key, el)
                  if (el) rowEls.current.set(row.key, el)
                  else rowEls.current.delete(row.key)
                }}
                className={[
                  'row',
                  row.hasChildren ? 'row--branch' : '',
                  onFlow ? 'row--flow' : '',
                  isSelected ? 'row--selected' : '',
                  selected && !onFlow ? 'row--dim' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{ paddingLeft: 8 + row.level * 12 }}
                onClick={() => {
                  setFocusedKey(row.key)
                  onSelect(hop.id, row.path)
                }}
                onKeyDown={(event) => onKeyDown(event, row, index)}
              >
                <span className="row__marker" aria-hidden="true">
                  {onFlow ? '●' : ''}
                </span>

                {row.hasChildren ? (
                  <button
                    type="button"
                    className="row__chevron"
                    tabIndex={-1}
                    aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${row.node.name}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      onToggle(row.key)
                    }}
                  >
                    {row.expanded ? '▾' : '▸'}
                  </button>
                ) : (
                  <span className="row__chevron row__chevron--empty" aria-hidden="true" />
                )}

                <span
                  className={optional ? 'row__name row__name--optional' : 'row__name'}
                  title={row.node.name}
                >
                  {row.node.name}
                  {optional && <span aria-hidden="true">?</span>}
                  {optional && <span className="sr-only"> (optional)</span>}
                </span>

                <span className="badge" title={row.node.type}>
                  {TYPE_ABBREV[row.node.type]}
                </span>

                {isRepeating(row.node.cardinality) && (
                  <span className="badge badge--card" title="Cardinality">
                    {formatCardinality(row.node.cardinality)}
                  </span>
                )}

                {row.node.sensitive && (
                  <span className="badge badge--sensitive" title="Sensitive data">
                    <span aria-hidden="true">■</span>
                    <span className="sr-only">sensitive</span>
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
