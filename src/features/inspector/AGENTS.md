# inspector/

Side panel for the traced field: its facts, the flow path through every system, and the non-trivial rules along it.

- Passthrough links (`isTrivial`: one source, same path, no transform, guard or filter; renames do not count) collapse into a count; every other link is listed. That is what keeps a five-hop trace readable.
- The legend renders real marks: `.badge` and `.chip` from `shared/marks.css`, and `.row__name--optional` from `chain-view/hop-pane.css`. Restyling a mark in the panes restyles the legend with it; keep it that way rather than copying styles here.
- Trail steps are buttons that re-trace; the current one carries `aria-current`.
