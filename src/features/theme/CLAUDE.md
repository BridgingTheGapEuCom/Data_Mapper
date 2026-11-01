# theme/

Light/dark preference.

- The inline script in `index.html` resolves the theme before first paint, so dark-mode users never see a white flash. It duplicates `resolveTheme` in plain ES5. Change one and you must change the other.
- Storage access is wrapped in try/catch: some browsers throw on `localStorage` from a `file://` origin, and losing the preference is acceptable where a blank screen is not.
- Two values only, no `'system'` sentinel. The OS preference is the default until the user picks.
