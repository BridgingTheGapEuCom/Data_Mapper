# lineage/

What a trace reaches. Pure logic, consumed by chain-view, the inspector and the status bar.

`computeLineage` walks forward and backward from the seed independently, over links bucketed by `hopId::channel` (`buildAdjacency`), so fan-out and fan-in need no special cases. Three behaviours, each pinned by tests in `lineage.test.ts`:

- **Subtree-aware**: tracing `addresses` includes the flows of every field beneath it.
- **Directional**: a field reached downstream keeps walking downstream only. Walking back up drags in sibling flows that merely share a target.
- **Branch-honest**: data leaving through one branch never lights up another. In `orchestratedFanout`, `customer/phoneNumber` leaves through the billing branch only; the party branch stays dark.

`describeLineage` writes the sentence the status bar's live region announces. Screen-reader users get the trace result only from it, so it must name the seed and the reach in plain words.
