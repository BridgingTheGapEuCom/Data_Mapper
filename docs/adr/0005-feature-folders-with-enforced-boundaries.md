# Feature folders with lint-enforced boundaries

Work arrives one vertical slice at a time, often done by an AI agent, so code is grouped by feature (`src/features/<name>/`) rather than by layer. One slice's work then stays in one folder. The cost of feature folders is that pure logic drifts into components and features reach into each other; ESLint blocks both, so the boundaries hold without anyone remembering them:

- Dependencies point one way: `app → features → shared, core`.
- `core/` imports only `core/`. `shared/` knows no feature. Nothing imports `app/`.
- A feature imports another feature only through its `index.ts`.
- `.ts` files are React-free; components are `.tsx`, hooks are `use*.ts`.
- Fixtures are imported only by `app/` and tests.

## Considered Options

- **Layered (`domain/`, `ui/`, `state/`)**: one feature's change touches three or four folders.
- **Workspace packages (`packages/model`, `packages/web`)**: the strongest boundary, but too much setup overhead at ~4k lines. Revisit if a CLI validator or the Tauri shell needs the model on its own.
