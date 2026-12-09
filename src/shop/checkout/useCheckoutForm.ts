// The checkout form's state in one hook (RULES 5 structure 2): field errors, which fields were typed in, the error summary,
// the server's message and the placing state. Timing follows the forms guide's matrix: typing only clears an error, leaving
// a field that was typed in checks it, submit checks everything and moves the focus to the error summary (or the message).
// Inputs stay uncontrolled, so nothing typed is lost on an error and autofill works as the browser means it to.
import { useEffect, useRef, useState, type FocusEvent, type FormEvent } from "react"
import { t } from "@/shop/i18n/t"
import type { CheckoutField, CheckoutValues, FieldErrors, PlaceResult } from "./types"
import { fieldOrder, validateCheckout, validateField, type CheckContext } from "./validate"
import { formValues } from "./values"

type Options = {
  context: CheckContext
  onSubmit: (values: CheckoutValues) => Promise<PlaceResult>
  initialErrors?: FieldErrors
  initialMessage?: string
}

const isField = (name: string): name is CheckoutField => (fieldOrder as string[]).includes(name)
const nameOf = (event: { target: EventTarget }) => (event.target instanceof HTMLElement ? event.target.getAttribute("name") ?? "" : "")
const hasAny = (errors: FieldErrors) => Object.values(errors).some(Boolean)

export function useCheckoutForm({ context, onSubmit, initialErrors = {}, initialMessage }: Options) {
  const [errors, setErrors] = useState<FieldErrors>(initialErrors)
  const [message, setMessage] = useState(initialMessage)
  const [summaryShown, setSummaryShown] = useState(hasAny(initialErrors))
  const [placing, setPlacing] = useState(false)
  const [focusOn, setFocusOn] = useState<{ to: "summary" | "message"; tick: number } | null>(null)
  const typed = useRef(new Set<string>())
  const busy = useRef(false)
  const summaryRef = useRef<HTMLDivElement>(null)
  const messageRef = useRef<HTMLDivElement>(null)

  // after the render that shows them, so the element exists
  useEffect(() => {
    if (focusOn) (focusOn.to === "summary" ? summaryRef : messageRef).current?.focus()
  }, [focusOn])

  const check = (form: HTMLFormElement | null, field: CheckoutField) => (form ? validateField(field, formValues(new FormData(form)), context) : undefined)

  const onInput = (event: FormEvent<HTMLFormElement>) => {
    const name = nameOf(event)
    if (!isField(name)) return
    typed.current.add(name)
    if (errors[name] && !check(event.currentTarget, name)) setErrors((now) => ({ ...now, [name]: undefined }))
  }

  const onBlur = (event: FocusEvent<HTMLFormElement>) => {
    const name = nameOf(event)
    if (!isField(name) || !typed.current.has(name)) return
    const error = check(event.currentTarget, name)
    if (error !== errors[name]) setErrors((now) => ({ ...now, [name]: error }))
  }

  const fail = (found: FieldErrors, text: string | undefined) => {
    setErrors(found)
    setMessage(text)
    setSummaryShown(hasAny(found))
    setFocusOn((now) => ({ to: hasAny(found) ? "summary" : "message", tick: (now?.tick ?? 0) + 1 }))
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy.current) return
    const values = formValues(new FormData(event.currentTarget))
    const found = validateCheckout(values, context)
    if (hasAny(found)) return fail(found, undefined)
    busy.current = true
    setPlacing(true)
    setMessage(undefined)
    setSummaryShown(false)
    let result: PlaceResult
    try {
      result = await onSubmit(values)
    } catch {
      result = { ok: false, message: t("error.unavailable") }
    }
    // on success the page moves on to the order; the form stays busy until then, so it cannot be sent twice
    if (result.ok) return
    busy.current = false
    setPlacing(false)
    const fieldErrors = result.fieldErrors ?? {}
    fail(fieldErrors, result.message ?? (hasAny(fieldErrors) ? undefined : t("checkout.failed.text")))
  }

  const clear = (field: CheckoutField) => setErrors((now) => (now[field] ? { ...now, [field]: undefined } : now))

  return { errors, message, summaryShown: summaryShown && hasAny(errors), placing, summaryRef, messageRef, onInput, onBlur, submit, clear }
}
