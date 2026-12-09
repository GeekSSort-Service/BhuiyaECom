// Light, dark, or whatever the computer or phone is set to. Kept on this device only: it is a matter of taste, not of
// the shop. index.html applies it before the first paint, so the page never flashes the wrong colours.

export type Theme = "system" | "light" | "dark"
const KEY = "shop-admin-theme"

export const readTheme = (saved: string | null): Theme => (saved === "light" || saved === "dark" ? saved : "system")

export function savedTheme(): Theme {
  try {
    return readTheme(localStorage.getItem(KEY))
  } catch {
    return "system"
  }
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === "system") root.removeAttribute("data-theme")
  else root.setAttribute("data-theme", theme)
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // a private window: it holds until the tab is closed
  }
}
