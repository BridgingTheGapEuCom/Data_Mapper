import { useMemo } from 'react'
import { formatCardinality, type Channel, type MappingDoc } from '../../core/types'
import type { Lineage } from '../lineage'
import '../../shared/marks.css'
import './inspector.css'

type Props = {
  doc: MappingDoc
  channel: Channel
  selected: { hopId: string; path: string } | null
  lineage: Lineage
  onSelect: (hopId: string, path: string) => void
}

/** Look up a field node by its slash path within a hop's channel. */
function findNode(doc: MappingDoc, hopId: string, channel: Channel, path: string) {
  let nodes = doc.hops.find((h) => h.id === hopId)?.channels[channel]
  let node = undefined
  for (const segment of path.split('/')) {
    node = nodes?.find((n) => n.name === segment)
    nodes = node?.children
    if (!node) return undefined
  }
  return node
}

export function Inspector({ doc, channel, selected, lineage, onSelect }: Props) {
  const node = selected ? findNode(doc, selected.hopId, channel, selected.path) : undefined

  /**
   * The ordered trail is the whole point of the tool: one row per system, in
   * chain order, showing what the field is called there.
   */
  const trail = useMemo(() => {
    if (!selected) return []
    return doc.hops
      .map((hop) => {
        const paths = [...lineage.fields]
          .filter((key) => key.startsWith(`${hop.id}::${channel}::`))
          .map((key) => key.split('::')[2])
        return { hop, paths }
      })
      .filter((entry) => entry.paths.length > 0)
  }, [doc, channel, lineage, selected])

  const rules = useMemo(() => doc.links.filter((link) => lineage.links.has(link.id)), [doc, lineage])

  /**
   * Same-name, unconditional hops are the majority on any real chain and they
   * crowd out the one rule that actually does something. Summarise them.
   */
  const isTrivial = (rule: (typeof rules)[number]) =>
    rule.targeting === 'one-to-one' &&
    !rule.when &&
    !rule.transform &&
    rule.from.length === 1 &&
    !rule.from[0].filter &&
    rule.from[0].path === rule.to.path

  const notable = rules.filter((r) => !isTrivial(r))
  const trivial = rules.filter(isTrivial)

  if (!selected || !node) {
    return (
      <aside className="inspector" aria-label="Field details">
        <div className="inspector__empty">
          <h2>Trace a field</h2>
          <p>Select any field to see every system it flows through, and the rules along the way.</p>
          <dl className="legend">
            <dt>
              <span className="badge">str</span>
            </dt>
            <dd>Data type</dd>
            <dt>
              <span className="badge badge--card">1..*</span>
            </dt>
            <dd>Repeating — cardinality</dd>
            <dt>
              <span className="row__name row__name--optional">
                name<span aria-hidden="true">?</span>
              </span>
            </dt>
            <dd>Optional field</dd>
            <dt>
              <span className="badge badge--sensitive" aria-hidden="true">
                ■
              </span>
            </dt>
            <dd>Sensitive — masked in exports</dd>
            <dt>
              <span aria-hidden="true">●</span>
            </dt>
            <dd>On the traced flow</dd>
          </dl>
        </div>
      </aside>
    )
  }

  const hopTitle = doc.hops.find((h) => h.id === selected.hopId)?.title ?? selected.hopId

  return (
    <aside className="inspector" aria-label="Field details">
      <header className="inspector__header">
        <p className="inspector__eyebrow">{hopTitle}</p>
        <h2 className="inspector__name">{node.name}</h2>
        <p className="inspector__path">{selected.path}</p>
      </header>

      <dl className="facts">
        <dt>Type</dt>
        <dd>{node.type}</dd>
        <dt>Cardinality</dt>
        <dd>{formatCardinality(node.cardinality)}</dd>
        {node.restriction && (
          <>
            <dt>Restriction</dt>
            <dd>
              <code>{node.restriction}</code>
            </dd>
          </>
        )}
        {node.sample && (
          <>
            <dt>Sample</dt>
            <dd>
              <code>{node.sensitive ? '••••••••' : node.sample}</code>
            </dd>
          </>
        )}
        {node.sensitive && (
          <>
            <dt>Sensitive</dt>
            <dd>Yes — masked here and in exports</dd>
          </>
        )}
        {node.comment && (
          <>
            <dt>Comment</dt>
            <dd>{node.comment}</dd>
          </>
        )}
      </dl>

      <section className="inspector__section">
        <h3>
          Flow path <span className="count">{trail.length} systems</span>
        </h3>
        <ol className="trail">
          {trail.map(({ hop, paths }) => (
            <li
              key={hop.id}
              className={hop.id === selected.hopId ? 'trail__item trail__item--here' : 'trail__item'}
            >
              <span className="trail__hop">{hop.title}</span>
              {paths.map((path) => (
                <button
                  type="button"
                  key={path}
                  className="trail__field"
                  onClick={() => onSelect(hop.id, path)}
                  aria-current={hop.id === selected.hopId && path === selected.path ? 'true' : undefined}
                >
                  {path.split('/').pop()}
                  {path.includes('/') && (
                    <span className="trail__parent"> in {path.split('/').slice(0, -1).join('/')}</span>
                  )}
                </button>
              ))}
            </li>
          ))}
        </ol>
      </section>

      {rules.length > 0 && (
        <section className="inspector__section">
          <h3>
            Rules on this path <span className="count">{rules.length}</span>
          </h3>

          {notable.length > 0 && (
            <ul className="rules">
              {notable.map((rule) => {
                const from = doc.hops.find((h) => h.id === rule.fromHop)?.title ?? rule.fromHop
                const to = doc.hops.find((h) => h.id === rule.toHop)?.title ?? rule.toHop
                return (
                  <li key={rule.id} className="rule">
                    <p className="rule__hops">
                      {from} <span aria-hidden="true">→</span>
                      <span className="sr-only">to</span> {to}
                    </p>
                    <p className="rule__paths">
                      {rule.from.map((e) => (
                        <code key={e.path} title={e.path}>
                          {e.path.split('/').pop()}
                          {e.filter && <span className="rule__filter">[{e.filter}]</span>}
                        </code>
                      ))}
                      <span aria-hidden="true"> → </span>
                      <code title={rule.to.path}>{rule.to.path.split('/').pop()}</code>
                    </p>
                    <p className="rule__meta">
                      <span className="chip chip--rule">{rule.targeting}</span>
                      {rule.when && <code>{rule.when}</code>}
                      {rule.transform?.map((t) => (
                        <span className="chip chip--rule" key={t.fn}>
                          {t.fn}
                        </span>
                      ))}
                    </p>
                    {rule.note && <p className="rule__note">{rule.note}</p>}
                  </li>
                )
              })}
            </ul>
          )}

          {trivial.length > 0 && (
            <p className="rules__trivial">
              {trivial.length} unchanged passthrough{trivial.length === 1 ? '' : 's'}
              {notable.length > 0 ? ' elsewhere on the path' : ' — the field is carried unchanged'}.
            </p>
          )}
        </section>
      )}
    </aside>
  )
}
