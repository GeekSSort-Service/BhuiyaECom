// jsdom has <dialog> but no showModal(): this stands in for the browser's part in component tests. It opens and closes the
// element, fires "close" as the browser does, and moves the focus in and back to the opener like a real modal. It is not the
// real thing (no top layer, no inert page, no Esc): those are checked in a real browser. Use installDialog() in beforeEach
// and uninstallDialog() in afterEach.
type DialogWithOpener = HTMLDialogElement & { __opener?: Element | null }

const saved: Partial<Record<"showModal" | "close", PropertyDescriptor>> = {}

function showModal(this: DialogWithOpener) {
  if (this.open) return
  this.__opener = document.activeElement
  this.setAttribute("open", "")
  const first = this.querySelector<HTMLElement>("[autofocus]") ?? this.querySelector<HTMLElement>("button, [href], input, select, textarea")
  first?.focus()
}

function close(this: DialogWithOpener, returnValue?: string) {
  if (!this.open) return
  if (returnValue !== undefined) this.returnValue = returnValue
  this.removeAttribute("open")
  this.dispatchEvent(new Event("close"))
  if (this.__opener instanceof HTMLElement) this.__opener.focus()
}

export function installDialog() {
  const proto = HTMLDialogElement.prototype
  saved.showModal = Object.getOwnPropertyDescriptor(proto, "showModal")
  saved.close = Object.getOwnPropertyDescriptor(proto, "close")
  Object.defineProperty(proto, "showModal", { value: showModal, configurable: true, writable: true })
  Object.defineProperty(proto, "close", { value: close, configurable: true, writable: true })
}

export function uninstallDialog() {
  const proto = HTMLDialogElement.prototype
  for (const key of ["showModal", "close"] as const) {
    const before = saved[key]
    if (before) Object.defineProperty(proto, key, before)
    else delete (proto as unknown as Record<string, unknown>)[key]
  }
}

/** What the browser does on Esc or a back gesture: "cancel", then (unless stopped) close. */
export function requestClose(dialog: HTMLDialogElement) {
  const cancel = new Event("cancel", { cancelable: true })
  if (dialog.dispatchEvent(cancel)) dialog.close()
}
