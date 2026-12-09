// The shop's colour (Settings → Appearance), one for every screen of every member of staff. From the one colour the
// owner picks, the shades the screens need are worked out so that text stays readable (WCAG 4.5:1): a darker one for
// links and for buttons with white text, and a lighter one for dark mode. index.html applies the last shades before
// anything is drawn; the server's colour is read after signing in.

/** Violet: the colour until the owner picks one. */
export const FIRST_COLOUR = "#5442e0"

/** Ready colours to pick from; any other colour can be typed. */
export const COLOURS: [string, string][] = [
  ["#5442e0", "Violet"],
  ["#2563eb", "Blue"],
  ["#0f766e", "Teal"],
  ["#15803d", "Green"],
  ["#c2410c", "Orange"],
  ["#be123c", "Red"],
  ["#be185d", "Pink"],
  ["#27272a", "Black"],
]

type Rgb = [number, number, number]

export function rgb(hex: string): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const hexOf = ([r, g, b]: Rgb) => `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`

/** How bright a colour looks (WCAG relative luminance). */
function luminance([r, g, b]: Rgb) {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export function contrast(a: string, b: string) {
  const [x, y] = [rgb(a), rgb(b)]
  if (!x || !y) return 1
  const [l1, l2] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number]
  return (l1 + 0.05) / (l2 + 0.05)
}

const mix = (from: Rgb, to: Rgb, share: number): Rgb => [0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * share) as Rgb

/** The colour moved towards `towards` in small steps until it reads at 4.5:1 on `on`. */
function readable(colour: Rgb, on: string, towards: Rgb): string {
  for (let step = 0; step <= 20; step++) {
    const tried = hexOf(mix(colour, towards, step / 20))
    if (contrast(tried, on) >= 4.5) return tried
  }
  return hexOf(towards)
}

export type Shades = { acc: string; btn: string; soft: string; accDark: string; btnDark: string; softDark: string }

const soft = (hex: string, alpha: number) => {
  const [r, g, b] = rgb(hex) ?? [84, 66, 224]
  return `rgba(${r},${g},${b},${alpha})`
}

/** The shades of one colour: on white (light mode) and on the near-black cards of dark mode. */
export function shades(colour: string): Shades {
  const base = rgb(colour) ?? rgb(FIRST_COLOUR)!
  // links on white, and white text on a button: the same darker shade does both
  const acc = readable(base, "#ffffff", [0, 0, 0])
  // links on dark cards: lighter
  const accDark = readable(base, "#111113", [255, 255, 255])
  return { acc, btn: acc, soft: soft(acc, 0.12), accDark, btnDark: acc, softDark: soft(accDark, 0.18) }
}

const CACHE = "shop-admin-colour"

/** Puts the shades on the page; the stylesheet reads them (`--acc-l` and friends). */
export function applyColour(colour: string) {
  const s = shades(colour)
  const style = document.documentElement.style
  const props: [string, string][] = [
    ["--acc-l", s.acc],
    ["--acc-btn-l", s.btn],
    ["--acc2-l", s.soft],
    ["--acc-d", s.accDark],
    ["--acc-btn-d", s.btnDark],
    ["--acc2-d", s.softDark],
  ]
  for (const [name, value] of props) style.setProperty(name, value)
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", s.btn)
  try {
    localStorage.setItem(CACHE, JSON.stringify(props))
  } catch {
    // a private window: the colour comes from the server on each load
  }
}

