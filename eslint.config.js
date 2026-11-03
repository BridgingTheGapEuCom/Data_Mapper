import { readdirSync } from 'node:fs'
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import { importX } from 'eslint-plugin-import-x'
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript'
import globals from 'globals'

const features = readdirSync('src/features', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

const TESTS = ['src/**/*.test.ts', 'src/**/*.test.tsx']

/**
 * Architecture boundaries, enforced rather than documented. Dependencies point
 * one way: app → features → shared/core. See docs/adr/0005.
 */
const boundaries = [
  {
    target: './src/core',
    from: ['./src/features', './src/shared', './src/app', './src/fixtures'],
    message: 'core/ is the kernel: it imports nothing but core/.',
  },
  {
    target: './src/shared',
    from: ['./src/features', './src/app', './src/fixtures'],
    message: 'shared/ is domain-agnostic UI: it must not know about features or the app.',
  },
  {
    target: ['./src/features', './src/shared', './src/core', './src/fixtures'],
    from: './src/app',
    message: 'app/ is the composition root. Nothing imports it except main.tsx.',
  },
  {
    target: ['./src/features', './src/shared'],
    from: './src/fixtures',
    message: 'Fixtures are sample data for the app and tests, not something a feature depends on.',
  },
  // A feature may import another feature only through its index.ts.
  ...features.map((feature) => ({
    target: `./src/features/${feature}`,
    from: './src/features',
    except: [`./${feature}`, ...features.filter((f) => f !== feature).map((f) => `./${f}/index.ts`)],
    message: 'Import another feature through its index.ts, not its internals.',
  })),
]

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'reference/'] },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'import-x': importX },
    settings: {
      'import-x/resolver-next': [createTypeScriptImportResolver()],
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'import-x/no-restricted-paths': ['error', { zones: boundaries }],
      'import-x/no-cycle': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },

  // WCAG 2.2 AA is a gate (AGENTS.md), so a11y lint findings are errors.
  { files: ['src/**/*.tsx'], ...jsxA11y.flatConfigs.strict },

  // Pure logic stays React-free: `.ts` files hold logic, `.tsx` files hold
  // components. The only `.ts` exception is a `use*.ts` hook.
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/use*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'Logic in .ts files stays React-free. Hooks go in use*.ts.' },
            { name: 'react-dom', message: 'Logic in .ts files stays React-free.' },
          ],
        },
      ],
    },
  },

  // Tests may reach for fixtures from anywhere, core included.
  {
    files: TESTS,
    rules: {
      'import-x/no-restricted-paths': [
        'error',
        { zones: boundaries.filter((zone) => zone.from !== './src/fixtures').map(withoutFixtures) },
      ],
    },
  },

  {
    files: ['*.{js,ts}', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
)

function withoutFixtures(zone) {
  if (!Array.isArray(zone.from)) return zone
  return { ...zone, from: zone.from.filter((path) => path !== './src/fixtures') }
}
