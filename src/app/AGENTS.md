# app/

Composition root: owns the view state and wires features together. Nothing imports from here except `main.tsx`.

- Every state change is an `Action` in `state.ts`, handled by `reduce` and covered in `state.test.ts`. `App.tsx` dispatches; it holds no transition logic.
- An action that changes the document, channel or scope must say what happens to `selected` and `collapsed`. Both are keyed by `fieldKey`, so they go stale silently when what they point at changes.
- `global.css` holds the colour tokens and both theme palettes. Every colour elsewhere reads a `var(--...)` from it, so a palette change is one edit here, re-checked at 4.5:1 for text and 3:1 for lineage signals.
