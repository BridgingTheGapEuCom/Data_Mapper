import type { Channel, MappingDoc } from '../domain/types'
import type { Lineage } from '../domain/lineage'
import type { Geometry } from './ChainView'

type Props = {
  doc: MappingDoc
  channel: Channel
  geometry: Geometry
  lineage: Lineage
  hopIndex: Map<string, number>
  resolveEndpoint: (hopId: string, path: string) => { y: number; paneIndex: number } | undefined
  dimUnrelated: boolean
}

type Ribbon = {
  id: string
  d: string
  active: boolean
  /** Response and error links run right-to-left, which reads as flowing back. */
  reversed: boolean
}

/**
 * Curved connectors drawn in the gutter space between panes — never over field
 * text, which is the trick that keeps Meld and DataWeave readable at density.
 *
 * Purely decorative: every relationship a ribbon shows is also in the DOM as
 * lineage highlighting and in the inspector's rule list.
 */
export function Ribbons(props: Props) {
  const { doc, channel, geometry, lineage, hopIndex, resolveEndpoint, dimUnrelated } = props
  if (geometry.panes.length === 0) return null

  const seen = new Set<string>()
  const ribbons: Ribbon[] = []

  for (const link of doc.links) {
    if (link.channel !== channel) continue
    const fromIdx = hopIndex.get(link.fromHop)
    const toIdx = hopIndex.get(link.toHop)
    if (fromIdx === undefined || toIdx === undefined) continue

    const reversed = fromIdx > toIdx
    const source = geometry.panes[fromIdx]
    const target = geometry.panes[toIdx]
    if (!source || !target) continue

    const x1 = reversed ? source.left : source.right
    const x2 = reversed ? target.right : target.left
    const active = lineage.links.has(link.id)

    const toPoint = resolveEndpoint(link.toHop, link.to.path)
    if (!toPoint) continue

    for (const end of link.from) {
      const fromPoint = resolveEndpoint(link.fromHop, end.path)
      if (!fromPoint) continue

      // Collapsed subtrees make many links resolve to the same two points.
      const dedupe = `${x1}:${fromPoint.y}:${x2}:${toPoint.y}:${active}`
      if (seen.has(dedupe)) continue
      seen.add(dedupe)

      const bend = (x2 - x1) * 0.5
      ribbons.push({
        id: `${link.id}-${end.path}`,
        d: `M ${x1} ${fromPoint.y} C ${x1 + bend} ${fromPoint.y}, ${x2 - bend} ${toPoint.y}, ${x2} ${toPoint.y}`,
        active,
        reversed,
      })
    }
  }

  // Active ribbons paint last so they sit above the dimmed ones.
  ribbons.sort((a, b) => Number(a.active) - Number(b.active))

  return (
    <svg
      className="ribbons"
      width={geometry.width}
      height={geometry.height}
      aria-hidden="true"
      focusable="false"
    >
      {ribbons.map((r) => (
        <path
          key={r.id}
          d={r.d}
          className={[
            'ribbon',
            r.active ? 'ribbon--active' : dimUnrelated ? 'ribbon--dim' : '',
            r.reversed ? 'ribbon--reversed' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        />
      ))}
    </svg>
  )
}
