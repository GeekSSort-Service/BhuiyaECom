// Small shared pieces.
import { useCallback, useEffect, useId, useState, type ReactNode } from "react"
import { Refused } from "./api"
import { known } from "./lang"
import { byBox, formLine, hasBox, problemId, type Boxes, type FieldProblem } from "./logic/fields"

/** Loads something, and can load it again. */
export function useLoad<T>(load: () => Promise<T>, keys: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState("")
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let current = true
    load().then(
      (value) => current && (setData(value), setError("")),
      (problem: Error) => current && setError(problem.message),
    )
    return () => {
      current = false
    }
    // `load` is made anew on every render; `keys` say when it really changes
  }, [...keys, turn])
  const again = useCallback(() => setTurn((n) => n + 1), [])
  return { data, error, again }
}

/**
 * Runs one action at a time and keeps its error. `boxes`: the boxes this screen shows, by the names the server uses;
 * a problem the server names for one of them is shown under that box (`box(name)` on the input, `<FieldError>` under
 * it), and `error` then only points to them. A problem with no box here stays in `error`, whole.
 */
export function useAction(boxes: Boxes = []) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [named, setNamed] = useState<FieldProblem[]>([])
  const prefix = useId()
  const fields = byBox(named)
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError("")
    setNamed([])
    // the button that was pressed (or the form's own, when Enter was pressed in a box) shows a spinner while it works
    const active = document.activeElement
    const form = active?.closest("form")
    const pressed = active instanceof HTMLButtonElement ? active : form?.querySelector<HTMLButtonElement>('button[type="submit"]')
    pressed?.setAttribute("aria-busy", "true")
    try {
      await action()
      return true
    } catch (problem) {
      const message = (problem as Error).message
      const all = problem instanceof Refused ? problem.fields : []
      const found = all.filter((f) => hasBox(boxes, f.field))
      setNamed(found)
      setError(formLine(message, all, boxes))
      // the first wrong box is where the person goes next
      if (found.length > 0) requestAnimationFrame(() => (form ?? document).querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return false
    } finally {
      pressed?.removeAttribute("aria-busy")
      setBusy(false)
    }
  }
  /** For the box itself: marks it wrong and points to the words under it. */
  const box = (name: string) =>
    fields[name] ? { "aria-invalid": true as const, "aria-describedby": problemId(prefix, name) } : {}
  /** The words for under a box, or "". */
  const problemAt = (name: string) => fields[name] ?? ""
  const clear = () => (setError(""), setNamed([]))
  return { busy, error, setError, run, fields, box, problemAt, clear, prefix }
}

/** One action with its refused boxes, for pieces that show boxes of a form they are given. */
export type Action = ReturnType<typeof useAction>

/** The words under one box, when the server said it is wrong. */
export function FieldError({ of, name }: { of: Pick<Action, "problemAt" | "prefix">; name: string }) {
  const text = of.problemAt(name)
  return text ? (
    <span id={problemId(of.prefix, name)} className="field-problem">
      {text}
    </span>
  ) : null
}

/** A problem in words. A refusal from the server with Bangla in a file of words shows in Bangla. */
export function Problem({ text }: { text: string }) {
  return text ? (
    <p className="problem" role="alert">
      {known(text)}
    </p>
  ) : null
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

/** A button that must be tapped twice: the first tap only asks. */
export function Sure({ label, name, ask, onYes, disabled }: { label: ReactNode; /** What the button does, when its label is only an icon. */ name?: string; ask: string; onYes: () => void; disabled?: boolean }) {
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (!asked) return
    const forget = setTimeout(() => setAsked(false), 4000)
    return () => clearTimeout(forget)
  }, [asked])
  return (
    <button
      type="button"
      className={asked ? "danger" : "quiet"}
      aria-label={asked ? undefined : name}
      disabled={disabled}
      onClick={() => (asked ? (setAsked(false), onYes()) : setAsked(true))}
    >
      {asked ? ask : label}
    </button>
  )
}
