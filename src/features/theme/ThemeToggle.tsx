import { Segmented } from '../../shared/Segmented'
import { THEMES } from './theme'
import { useTheme } from './useTheme'

/** Light/dark switch. Owns the theme state; nothing else in the app reads it. */
export function ThemeToggle() {
  const [theme, setTheme] = useTheme()

  return (
    <Segmented
      label="Colour theme"
      options={THEMES.map((t) => ({
        id: t.id,
        label: (
          <>
            <span aria-hidden="true">{t.id === 'dark' ? '●' : '○'}</span>
            {t.label}
          </>
        ),
      }))}
      value={theme}
      onChange={setTheme}
    />
  )
}
