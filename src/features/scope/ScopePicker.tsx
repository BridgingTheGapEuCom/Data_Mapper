import {
  channelsFor,
  DIRECTIONS,
  RESPONSE_CASES,
  type Channel,
  type Direction,
  type ResponseCase,
} from '../../core/types'
import { Segmented } from '../../shared/Segmented'
import './scope.css'

type Props = {
  direction: Direction
  responseCase: ResponseCase
  channel: Channel
  /** Field count per channel, from `channelFieldCounts`. */
  counts: ReadonlyMap<Channel, number>
  onPickScope: (direction: Direction, responseCase: ResponseCase) => void
  onPickChannel: (channel: Channel) => void
}

/**
 * Three levels, breadcrumbed: direction › response case › channel.
 *
 * Error is a case of a response, matching the spreadsheet's POSITIVE CASE /
 * ERROR CASE rows, so the case picker only appears under Response.
 */
export function ScopePicker({ direction, responseCase, channel, counts, onPickScope, onPickChannel }: Props) {
  const count = (id: Channel) => counts.get(id) ?? 0
  const caseCount = (c: ResponseCase) =>
    channelsFor('response', c).reduce((total, ch) => total + count(ch.id), 0)

  return (
    <div className="scope">
      <Segmented
        label="Message direction"
        options={DIRECTIONS}
        value={direction}
        onChange={(d) => onPickScope(d, responseCase)}
      />

      {direction === 'response' && (
        <>
          <span className="scope__crumb" aria-hidden="true">
            ›
          </span>
          <Segmented
            label="Response case"
            options={RESPONSE_CASES.map((c) => ({ ...c, count: caseCount(c.id) }))}
            value={responseCase}
            onChange={(c) => onPickScope('response', c)}
          />
        </>
      )}

      <span className="scope__crumb" aria-hidden="true">
        ›
      </span>
      <Segmented
        label="Channel"
        options={channelsFor(direction, responseCase).map((c) => ({
          id: c.id,
          label: c.label,
          count: count(c.id),
          disabled: count(c.id) === 0,
          title: count(c.id) === 0 ? 'Not declared on any system' : undefined,
        }))}
        value={channel}
        onChange={onPickChannel}
      />
    </div>
  )
}
