# chain-view/

The north-star view: one column per stage, panes stacked when a stage holds several hops, mapping ribbons in the gutters.

- All panes share one scroll container, so every row lives in one coordinate space and the ribbons are a single SVG overlay. Keep it that way; per-gutter SVGs need their own scroll sync.
- Geometry is measured from the DOM after each render that can move a row (doc, channel, filter, collapse) and on resize. A new input that changes row layout must be added to the measure effect's dependencies in `ChainView.tsx`, or ribbons drift from their rows.
- A ribbon endpoint whose row is hidden snaps to its nearest visible ancestor, so collapsing never hides that a connection exists.
- Ribbons sit behind the panes and show only in the gutters. Response and error ribbons are dashed and run right to left, so direction never depends on colour.
- Each pane is a `role="tree"` with a roving tabindex: one Tab stop per pane, arrow keys within it. Keyboard behaviour follows the WAI-ARIA tree pattern; extend `onKeyDown` in `HopPane.tsx` rather than adding handlers on rows.
- A traced row shows three non-colour signals: left bar, bold weight, bullet marker, plus `aria-current`. Untraced rows dim their badges, never their text, which stays at 4.5:1 or above.
