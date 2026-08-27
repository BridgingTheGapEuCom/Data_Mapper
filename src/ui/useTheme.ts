import { useCallback, useEffect, useState } from 'react'
import { resolveTheme, THEME_STORAGE_KEY, type Theme } from '../domain/theme'

const DARK_QUERY = '(prefers-color-scheme: dark)'

/* A file:// bundle has an opaque origin, where storage access throws outright in
   some browsers. Losing the preference is survivable; a blank screen is not. */
function read(): string | null {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY)
  } catch {
    return null
  }
}

function write(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    /* ignore */
  }
}

function prefersDark(): boolean {
  return window.matchMedia?.(DARK_QUERY).matches ?? false
}

/**
 * Current theme plus a setter that persists the choice.
 *
 * The inline script in index.html has already put the resolved theme on <html>
 * before first paint, so this reads the same inputs and lands on the same value
 * — no flash, no second pass.
 */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => resolveTheme(read(), prefersDark()))

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  // Follow the OS while the user has no stored choice of their own.
  useEffect(() => {
    const media = window.matchMedia?.(DARK_QUERY)
    if (!media) return
    const onChange = (event: MediaQueryListEvent) => {
      if (read() === null) setTheme(event.matches ? 'dark' : 'light')
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const choose = useCallback((next: Theme) => {
    write(next)
    setTheme(next)
  }, [])

  return [theme, choose]
}
