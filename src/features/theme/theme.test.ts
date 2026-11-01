import { describe, expect, it } from 'vitest'
import { parseTheme, resolveTheme, THEMES } from './theme'

describe('theme preference', () => {
  it('offers exactly light and dark, in that order', () => {
    expect(THEMES.map((t) => t.id)).toEqual(['light', 'dark'])
  })

  it('reads back the two values it writes', () => {
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme('dark')).toBe('dark')
  })

  /* A project file can be opened years later, or from a file:// origin where
     storage reads come back empty. Anything unrecognised must not stick. */
  it('rejects anything else rather than guessing', () => {
    expect(parseTheme(null)).toBeNull()
    expect(parseTheme('')).toBeNull()
    expect(parseTheme('Dark')).toBeNull()
    expect(parseTheme('system')).toBeNull()
  })

  it('follows the operating system until the user has chosen', () => {
    expect(resolveTheme(null, true)).toBe('dark')
    expect(resolveTheme(null, false)).toBe('light')
  })

  it('lets a stored choice override the operating system', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('falls back to the operating system when the stored value is junk', () => {
    expect(resolveTheme('midnight', true)).toBe('dark')
  })
})
