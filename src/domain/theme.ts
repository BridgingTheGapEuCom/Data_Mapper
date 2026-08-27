/**
 * Theme preference. Pure: the DOM and storage live in ui/useTheme.
 *
 * Two values only, no 'system' sentinel. The system preference is the *default*,
 * not a third state — one less thing to serialise, and the toggle stays a toggle.
 */

export type Theme = 'light' | 'dark'

export const THEMES: readonly { id: Theme; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]

/** localStorage key. Namespaced because file:// shares one origin across projects. */
export const THEME_STORAGE_KEY = 'dm.theme'

/** Narrow an untrusted string to a Theme, or null if it is not one. */
export function parseTheme(value: string | null | undefined): Theme | null {
  return THEMES.some((t) => t.id === value) ? (value as Theme) : null
}

/** Stored choice wins; otherwise mirror the operating system. */
export function resolveTheme(stored: string | null | undefined, prefersDark: boolean): Theme {
  return parseTheme(stored) ?? (prefersDark ? 'dark' : 'light')
}
