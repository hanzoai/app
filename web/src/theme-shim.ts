import { apply, read, useScheme, write } from '@hanzo/appearance'

export type ThemeChoice = 'light' | 'dark' | 'system'

function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function useThemeSetting() {
  const resolved: 'light' | 'dark' = useScheme() === 'light' ? 'light' : 'dark'
  const stored = read()?.theme
  const current: ThemeChoice = isThemeChoice(stored) ? stored : resolved
  return {
    current,
    resolvedTheme: resolved,
    set: (theme: string) => {
      if (isThemeChoice(theme)) {
        const next = { ...(read() ?? {}), theme }
        write(next)
        apply(next)
      }
    },
    toggle: () => {
      const nextTheme: ThemeChoice = resolved === 'dark' ? 'light' : 'dark'
      const next = { ...(read() ?? {}), theme: nextTheme }
      write(next)
      apply(next)
    },
  }
}

export function useRootTheme() {
  const { resolvedTheme, set } = useThemeSetting()
  return [resolvedTheme, set] as const
}

export function NextThemeProvider({ children }: { children?: unknown }) {
  return children ?? null
}
