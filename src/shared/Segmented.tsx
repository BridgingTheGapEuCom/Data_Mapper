import type { ReactNode } from 'react'
import './segmented.css'

export type SegmentedOption<T extends string> = {
  id: T
  label: ReactNode
  /** Badge after the label, e.g. a field count. */
  count?: number
  disabled?: boolean
  /** Tooltip; use it to say *why* an option is disabled. */
  title?: string
}

type Props<T extends string> = {
  /** Accessible name of the group — every segmented control needs one. */
  label: string
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (id: T) => void
}

/**
 * A row of mutually exclusive toggle buttons.
 *
 * `aria-pressed` buttons in a labelled group rather than a radio group: each
 * option is one Tab stop, which is what keyboard users of the spreadsheet-era
 * tools expect, and the pressed state is announced without extra wiring.
 */
export function Segmented<T extends string>({ label, options, value, onChange }: Props<T>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={option.id === value ? 'segmented__button segmented__button--on' : 'segmented__button'}
          aria-pressed={option.id === value}
          disabled={option.disabled}
          title={option.title}
          onClick={() => onChange(option.id)}
        >
          {option.label}
          {option.count !== undefined && <span className="segmented__count">{option.count}</span>}
        </button>
      ))}
    </div>
  )
}
