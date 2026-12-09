// A USB barcode scanner in "serial" (COM port) mode, which does not type like a keyboard. Chrome and Edge on a computer
// can read it (Web Serial): the owner or cashier allows it once with "Connect scanner"; after that the browser remembers it
// and it connects again by itself, also after it is unplugged and plugged back in.
// A scanner in keyboard mode needs none of this: it types into the box that has the cursor.
// On a phone the camera can scan too (`BarcodeDetector`, Android Chrome): its code goes in the same way.
//
// A scan is put into the page's scan box as if it had been typed and Enter pressed, so every screen that already takes
// a typed barcode (the till, Inventory, Purchases, a product's barcode box) takes a serial scan the same way.

import { useEffect, useState } from "react"
import { soundOn } from "./sound"

/** Collects the bytes a scanner sends into codes. A code ends with Enter (CR, LF or both); some scanners send none, so
 * `rest` is what is still waiting and the caller ends it after a short silence. */
export function splitCodes(waiting: string, arrived: string): { codes: string[]; rest: string } {
  const parts = (waiting + arrived).split(/[\r\n]+/)
  const rest = parts.pop() ?? ""
  return { codes: parts.map((c) => c.trim()).filter(Boolean), rest }
}

// boxes that take every scan while they are on the page, first the one on top: a new product's barcode, then a
// delivery's product search
const TAKE_ALL = ["product", "items"]

/** A scan presses Enter only in a scan box. Typed into any other box it just shows there: nothing is saved by it. */
export const entersOnScan = (box: HTMLInputElement) => box.dataset?.scan !== undefined

/** And only some scan boxes submit their form: scanning a pack must never save a half-typed product or delivery. */
export const submitsOnScan = (box: HTMLInputElement) => entersOnScan(box) && !TAKE_ALL.includes(box.dataset.scan ?? "")

/** The box a scan goes to. While a product or a delivery is being typed in: its own scan box, wherever the cursor is.
 * Else the scan box with the cursor, else the page's scan box (the last one: an open panel's), and only on a page with
 * none, the text box with the cursor. */
export function scanTarget(doc: Pick<Document, "activeElement" | "querySelectorAll">): HTMLInputElement | null {
  const all = [...doc.querySelectorAll<HTMLInputElement>("input[data-scan]")]
  for (const kind of TAKE_ALL) {
    const taking = all.filter((box) => box.dataset?.scan === kind)
    if (taking.length) return taking[taking.length - 1]!
  }
  const active = doc.activeElement as HTMLInputElement | null
  const typing = active && active.tagName === "INPUT" && ["text", "search", ""].includes(active.type ?? "") ? active : null
  if (typing && entersOnScan(typing)) return typing
  return all[all.length - 1] ?? typing
}

/** The scan box inside one part of the page (an open panel, or the page): the last marked one. `outsideDialogs`: not
 * one in an open panel. */
export function scanBoxIn(root: Pick<ParentNode, "querySelectorAll">, outsideDialogs = false): HTMLInputElement | null {
  const marked = [...root.querySelectorAll<HTMLInputElement>("input[data-scan]")].filter((box) => !outsideDialogs || !box.closest("dialog"))
  return marked[marked.length - 1] ?? null
}

/** Whether this browser can scan with its camera: a phone-sized touch screen with the barcode reader and a camera
 * (both need https). Where it cannot, no Scan button is shown. */
export function cameraCanScan(win: { BarcodeDetector?: unknown; navigator?: { mediaDevices?: { getUserMedia?: unknown } }; matchMedia?: (query: string) => { matches: boolean } }): boolean {
  return typeof win.BarcodeDetector === "function" && typeof win.navigator?.mediaDevices?.getUserMedia === "function" && !!win.matchMedia?.("(pointer: coarse)").matches
}

/** Types `code` into the box as a person would (React sees the change), and presses Enter in a scan box. */
function typeInto(box: HTMLInputElement, code: string) {
  box.focus()
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  setter?.call(box, code)
  box.dispatchEvent(new Event("input", { bubbles: true }))
  if (!entersOnScan(box)) return
  // after React has the new value
  setTimeout(() => {
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }))
    if (submitsOnScan(box)) box.form?.requestSubmit()
  }, 0)
}

let beeper: AudioContext | null = null
/** A short beep, so the person at the counter hears that the scan arrived. */
function beep() {
  try {
    beeper ??= new AudioContext()
    const tone = beeper.createOscillator()
    const volume = beeper.createGain()
    tone.frequency.value = 1800
    volume.gain.value = 0.08
    tone.connect(volume).connect(beeper.destination)
    tone.start()
    tone.stop(beeper.currentTime + 0.08)
  } catch {
    // no sound on this computer
  }
}

// Web Serial is not in TypeScript's own types yet: the few parts used here
type Port = {
  open(options: { baudRate: number }): Promise<void>
  close(): Promise<void>
  setSignals?(signals: { dataTerminalReady: boolean; requestToSend: boolean }): Promise<void>
  readable: ReadableStream<Uint8Array> | null
}
type Serial = EventTarget & { getPorts(): Promise<Port[]>; requestPort(): Promise<Port> }
const serial = (): Serial | null => (typeof navigator !== "undefined" && (navigator as { serial?: Serial }).serial) || null

let open: Port | null = null
let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
const listeners = new Set<(on: boolean) => void>()
const tell = (on: boolean) => listeners.forEach((l) => l(on))

/** A scan arrived for this box: a beep, then typed in and Enter pressed. */
export function deliverTo(box: HTMLInputElement, code: string) {
  // the till's bell button silences this beep too
  if (soundOn()) beep()
  typeInto(box, code)
}

function deliver(code: string) {
  const box = scanTarget(document)
  if (box) deliverTo(box, code)
}

async function listen(port: Port) {
  if (open) return
  open = port
  try {
    await port.open({ baudRate: 9600 })
    // many scanners stay quiet until the computer raises these two lines
    await port.setSignals?.({ dataTerminalReady: true, requestToSend: true }).catch(() => {})
    tell(true)
    const decoder = new TextDecoder()
    let waiting = ""
    let silence: ReturnType<typeof setTimeout> | undefined
    reader = port.readable?.getReader() ?? null
    while (reader) {
      const { value, done } = await reader.read()
      if (done) break
      clearTimeout(silence)
      const { codes, rest } = splitCodes(waiting, decoder.decode(value, { stream: true }))
      waiting = rest
      codes.forEach(deliver)
      if (waiting)
        silence = setTimeout(() => {
          const code = waiting.trim()
          waiting = ""
          if (code) deliver(code)
        }, 150)
    }
  } catch {
    // unplugged, or the port is open in another tab
  }
  try {
    reader?.releaseLock()
  } catch {
    // already let go
  }
  await port.close().catch(() => {})
  reader = null
  open = null
  tell(false)
}

let watching = false
/** Connects again to a scanner this browser was allowed before, now and whenever one is plugged in. */
function watch() {
  const s = serial()
  if (!s || watching) return
  watching = true
  const again = () => s.getPorts().then((ports) => ports[0] && listen(ports[0])).catch(() => {})
  again()
  s.addEventListener("connect", again)
}

/** Asks the browser to choose the scanner (a list the person picks from). */
export async function connectScanner(): Promise<boolean> {
  const s = serial()
  if (!s) return false
  try {
    const port = await s.requestPort()
    // it reads until the scanner is unplugged, so it is not waited for
    void listen(port)
    return true
  } catch {
    // the chooser was closed
    return false
  }
}

/** Whether this browser can use a serial scanner, and whether one is connected now. */
export function useScanner() {
  const [on, setOn] = useState(!!open)
  useEffect(() => {
    watch()
    listeners.add(setOn)
    return () => void listeners.delete(setOn)
  }, [])
  return { supported: !!serial(), on }
}
