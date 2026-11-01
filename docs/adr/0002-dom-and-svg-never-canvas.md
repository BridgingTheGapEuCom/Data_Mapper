# DOM and SVG, never canvas

WCAG 2.2 AA is a release gate. A `<canvas>` mapping view would need its own accessibility tree, focus model and keyboard handling rebuilt by hand, while DOM gives semantics, focus and screen-reader support for free. So fields are DOM elements and mapping ribbons are an SVG overlay drawn behind them. This holds for the S7 canvas-style view too: "canvas" there means the 2D layout, not the element.

## Considered Options

- **Canvas (or WebGL) with a parallel hidden DOM for assistive tech**: rejected. Two trees that must stay in sync, and every interaction implemented twice.
