# useReducer before a store library

PLAN.md proposed zustand for state. Until S5, only `App` reads the view state, so a plain `useReducer` (`src/app/state.ts`) gives everything needed at no dependency cost: named, unit-tested transitions, and one immutable value for undo/redo to snapshot. Move to a store when a second, distant component needs to subscribe. The reducer and its actions port across unchanged.
