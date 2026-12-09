// Till sounds, made by the browser (Web Audio, no sound files): a short beep when a product goes into the sale, a
// lower buzz when a scan finds nothing or something is refused, and a pleasant rising tone when a sale is complete.
// The bell on the till switches them off; the choice is kept in this browser.
//
// The serial scanner (scanner.ts) beeps by itself when a code arrives. A product added by that scan passes
// `{ scanned: true }` so the till does not beep a second time.

const KEY = "till-sound"

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off"
  } catch {
    return true
  }
}

export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off")
  } catch {
    // only for this visit
  }
}

export type Sound = "add" | "error" | "sale"

/** Notes: [start s, pitch Hz, length s, wave, loudness]. */
export const SOUNDS: Record<Sound, [number, number, number, OscillatorType, number][]> = {
  add: [[0, 1850, 0.07, "square", 0.06]],
  error: [
    [0, 220, 0.14, "sawtooth", 0.08],
    [0.18, 180, 0.2, "sawtooth", 0.08],
  ],
  sale: [
    [0, 880, 0.12, "triangle", 0.16],
    [0.1, 1320, 0.16, "triangle", 0.16],
    [0.22, 1760, 0.4, "sine", 0.12],
  ],
}

let context: AudioContext | undefined
function audio(): AudioContext | undefined {
  if (typeof window === "undefined" || typeof window.AudioContext === "undefined") return undefined
  context ??= new window.AudioContext()
  if (context.state === "suspended") context.resume().catch(() => {})
  return context
}
// a browser keeps sound locked until the page is touched once; a serial scan is not a touch, so unlock on the first
if (typeof window !== "undefined")
  for (const kind of ["pointerdown", "keydown"])
    window.addEventListener(
      kind,
      () => {
        try {
          audio()
        } catch {
          // no sound here
        }
      },
      { once: true },
    )

/** Plays a till sound, unless the bell is off. `scanned`: the serial scanner has just beeped for this add. */
export function play(sound: Sound, { scanned = false }: { scanned?: boolean } = {}) {
  if (!soundOn() || (scanned && sound === "add")) return
  try {
    const c = audio()
    if (!c) return
    for (const [at, hz, length, wave, loud] of SOUNDS[sound]) {
      const tone = c.createOscillator()
      const volume = c.createGain()
      const start = c.currentTime + at
      tone.type = wave
      tone.frequency.value = hz
      volume.gain.setValueAtTime(loud, start)
      // fade out, so it ends without a click
      volume.gain.exponentialRampToValueAtTime(0.0001, start + length)
      tone.connect(volume).connect(c.destination)
      tone.start(start)
      tone.stop(start + length + 0.02)
    }
  } catch {
    // a missing sound never stops a sale
  }
}
