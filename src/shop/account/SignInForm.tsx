"use client"
// Sign in with a mobile number and a one-time code sent by text message. Step 1: the number (PhoneField; checked here, sent in
// its stored form "+67570000000"). Step 2: one code field (never split boxes: the `sms-otp-form` guide), type text with the
// number keypad and autocomplete="one-time-code" so the phone offers the code from the message; where the browser has WebOTP
// it is filled in and sent without typing. The focus goes to the code field when step 2 opens and back to the number on
// "Use another number". A wrong code is marked on the field; too many tries and a failure are alerts.
// "Send a new code" waits as long as the server said; the button shows the seconds, and a polite status line speaks only when
// it may be pressed again (not every second). Nothing here calls the API: `onRequestCode` and `onVerify` are the caller's.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react"
import { phoneError, toE164 } from "@/shop/checkout/phone"
import { PhoneField } from "@/shop/checkout/PhoneField"
import type { PhoneRules } from "@/shop/checkout/types"
import { t } from "@/shop/i18n/t"
import { Alert } from "@/shop/ui/Alert"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { Field } from "@/shop/ui/Field"
import { TextInput } from "@/shop/ui/TextInput"
import type { RequestCodeResult, VerifyResult } from "./types"

type Props = {
  rules: PhoneRules
  onRequestCode: (phone: string) => Promise<RequestCodeResult>
  onVerify: (phone: string, code: string) => Promise<VerifyResult>
  /** Digits in the code. */
  codeLength?: number
  defaultPhone?: string
  className?: string
}

/** What went wrong last, shown as an alert (field errors sit on their field). */
type Problem = "tooManyCodes" | "tooManyTries" | { failed: "send" | "verify"; message?: string } | null

/** "+67570000000" as "+675 7000 0000": the country code, then the national digits in fours. */
export function showPhone(e164: string, rules: PhoneRules): string {
  const national = e164.slice(rules.prefix.length)
  return `${rules.prefix} ${national.replace(/(\d{4})(?=\d)/g, "$1 ")}`
}

function codeError(text: string, length: number): string | null {
  const digits = text.replace(/\s/g, "")
  if (digits === "") return t("account.signIn.codeMissing")
  return new RegExp(`^\\d{${length}}$`).test(digits) ? null : t("account.signIn.codeInvalid", { n: length, example: "1234567890".slice(0, length) })
}

const waitFor = (seconds: number) => {
  const from = Date.now()
  return { from, until: from + Math.max(0, seconds) * 1000 }
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`

/**
 * Seconds left in a wait that started at `from` and ends at `until` (Date.now() times), ticking once a second. It reads the
 * clock, so a sleeping tab catches up; `from` keeps a stale tick from counting a wait that has not started.
 */
function useCountdown({ from, until }: { from: number; until: number }) {
  const [now, setNow] = useState(from)
  useEffect(() => {
    if (until <= from) return
    const timer = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= until) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [from, until])
  return Math.max(0, Math.ceil((until - Math.max(now, from)) / 1000))
}

type OtpCredential = Credential & { code: string }

/** WebOTP where the browser has it: fills the field from the text message and sends the form. Aborted on every way out. */
function useWebOtp(active: boolean, form: RefObject<HTMLFormElement | null>, input: RefObject<HTMLInputElement | null>, round: number) {
  const controller = useRef<AbortController | null>(null)
  const stop = useCallback(() => {
    controller.current?.abort()
    controller.current = null
  }, [])
  useEffect(() => {
    if (!active || typeof window === "undefined" || !("OTPCredential" in window)) return
    const ac = new AbortController()
    controller.current = ac
    const request = { otp: { transport: ["sms"] }, signal: ac.signal } as CredentialRequestOptions
    navigator.credentials
      .get(request)
      .then((credential) => {
        const code = (credential as OtpCredential | null)?.code
        if (!code || !input.current) return
        input.current.value = code
        form.current?.requestSubmit()
      })
      .catch(() => {}) // aborted (sent by hand, new code, left the step) or dismissed: typing still works
    return () => ac.abort()
  }, [active, form, input, round])
  return stop
}

export function SignInForm({ rules, onRequestCode, onVerify, codeLength = 6, defaultPhone, className }: Props) {
  const id = useId()
  const phoneId = `${id}-phone`
  const codeId = `${id}-code`
  const [step, setStep] = useState<"phone" | "code" | "done">("phone")
  const [typedPhone, setTypedPhone] = useState(defaultPhone ?? "")
  const [phone, setPhone] = useState("") // stored form, once a code was sent
  const [phoneErr, setPhoneErr] = useState<string | null>(null)
  const [codeErr, setCodeErr] = useState<string | null>(null)
  const [problem, setProblem] = useState<Problem>(null)
  const [problems, setProblems] = useState(0) // a new key per alert, so the same words are read again
  const [pending, setPending] = useState<"send" | "verify" | "resend" | null>(null)
  const [resendWait, setResendWait] = useState({ from: 0, until: 0 })
  const [round, setRound] = useState(0) // one per code sent
  const [live, setLive] = useState("")
  const [focusTo, setFocusTo] = useState<"phone" | "code" | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const wait = useCountdown(resendWait)
  const stopWebOtp = useWebOtp(step === "code", formRef, codeRef, round)

  useEffect(() => {
    if (!focusTo) return
    document.getElementById(focusTo === "phone" ? phoneId : codeId)?.focus()
    setFocusTo(null)
  }, [focusTo, phoneId, codeId])

  // say once, politely, that a new code may be asked for; never count out loud
  const waited = useRef(false)
  useEffect(() => {
    if (step !== "code") return
    if (wait > 0) waited.current = true
    else if (waited.current) {
      waited.current = false
      setLive(t("account.signIn.resendReady"))
    }
  }, [wait, step])

  const show = (next: Problem) => {
    setProblem(next)
    setProblems((n) => n + 1)
  }

  const requestCode = async (stored: string): Promise<RequestCodeResult> => {
    try {
      return await onRequestCode(stored)
    } catch {
      return { kind: "error" }
    }
  }

  const sendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    const typed = String(new FormData(event.currentTarget).get("phone") ?? "")
    setTypedPhone(typed)
    const wrong = phoneError(typed, rules)
    setPhoneErr(wrong)
    if (wrong) {
      setFocusTo("phone")
      return
    }
    const stored = toE164(typed, rules)!
    setPending("send")
    const answer = await requestCode(stored)
    setPending(null)
    if (answer.kind !== "sent") {
      show(answer.kind === "rateLimited" ? "tooManyCodes" : { failed: "send", message: answer.message })
      return
    }
    setProblem(null)
    setPhone(stored)
    setCodeErr(null)
    setLive("")
    setResendWait(waitFor(answer.resendInSeconds))
    setRound((n) => n + 1)
    setStep("code")
    setFocusTo("code")
  }

  const resend = async () => {
    if (pending || wait > 0) return
    stopWebOtp()
    setPending("resend")
    setLive("")
    const answer = await requestCode(phone)
    setPending(null)
    if (answer.kind !== "sent") {
      show(answer.kind === "rateLimited" ? "tooManyCodes" : { failed: "send", message: answer.message })
      return
    }
    setProblem(null)
    setCodeErr(null)
    setResendWait(waitFor(answer.resendInSeconds))
    setRound((n) => n + 1)
    setLive(t("account.signIn.resent", { phone: showPhone(phone, rules) }))
  }

  const verify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    stopWebOtp()
    const typed = String(new FormData(event.currentTarget).get("code") ?? "")
    const wrong = codeError(typed, codeLength)
    setCodeErr(wrong)
    if (wrong) {
      setFocusTo("code")
      return
    }
    setPending("verify")
    let answer: VerifyResult
    try {
      answer = await onVerify(phone, typed.replace(/\s/g, ""))
    } catch {
      answer = { kind: "error" }
    }
    setPending(null)
    if (answer.kind === "ok") {
      setProblem(null)
      setStep("done")
      return
    }
    if (answer.kind === "wrongCode") {
      setProblem(null)
      setCodeErr(t("account.signIn.wrongCode"))
      setFocusTo("code")
      return
    }
    show(answer.kind === "rateLimited" ? "tooManyTries" : { failed: "verify", message: answer.message })
  }

  const back = () => {
    stopWebOtp()
    setProblem(null)
    setPhoneErr(null)
    setStep("phone")
    setFocusTo("phone")
  }

  const card = "@container grid gap-5 rounded-xl border border-line bg-card p-5 shadow-card sm:p-6"

  return (
    <div className={cn("grid gap-5", className)}>
      {step === "phone" ? (
        <form noValidate onSubmit={sendCode} onInput={() => phoneErr && setPhoneErr(null)} className={card}>
          <PhoneField
            id={phoneId}
            name="phone"
            rules={rules}
            required
            hint={t("account.signIn.phoneHint", { prefix: rules.prefix, example: rules.example })}
            error={phoneErr ?? undefined}
            defaultValue={typedPhone}
          />
          <Button type="submit" pending={pending === "send"} className="justify-self-start">
            {t("account.signIn.sendCode")}
          </Button>
        </form>
      ) : null}

      {step === "code" ? (
        <form ref={formRef} noValidate onSubmit={verify} onInput={() => codeErr && setCodeErr(null)} className={card}>
          <Field id={codeId} label={t("account.signIn.code")} hint={t("account.signIn.codeHint", { n: codeLength, phone: showPhone(phone, rules) })} error={codeErr ?? undefined}>
            {(field) => (
              <TextInput
                {...field}
                ref={codeRef}
                required
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                enterKeyHint="go"
                pattern={`\\d{${codeLength}}`}
                maxLength={codeLength + 4}
                spellCheck={false}
                className="max-w-[14ch] text-xl font-bold tracking-[0.35em] tabular-nums"
              />
            )}
          </Field>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button type="submit" pending={pending === "verify"}>
              {t("account.signIn.verify")}
            </Button>
            <Button
              variant="quiet"
              pending={pending === "resend"}
              aria-disabled={wait > 0 || undefined}
              onClick={resend}
              className="aria-disabled:cursor-not-allowed aria-disabled:text-muted aria-disabled:hover:bg-transparent"
            >
              {wait > 0 ? <span className="tabular-nums">{t("account.signIn.resendIn", { time: clock(wait) })}</span> : t("account.signIn.resend")}
            </Button>
          </div>
          <Button variant="quiet" size="sm" onClick={back} className="justify-self-start">
            {t("account.signIn.changeNumber")}
          </Button>
        </form>
      ) : null}

      {/* the step's quiet news: always on the page (a region that appears with its words is not read) */}
      <p role="status" data-testid="signin-live" className="text-[0.9375rem] text-muted empty:sr-only">
        {step === "code" ? live : ""}
      </p>

      {step === "done" ? (
        <Alert tone="success">{t("account.signIn.done")}</Alert>
      ) : null}
      {problem === "tooManyCodes" ? (
        <Alert key={problems} tone="warning" title={t("account.signIn.tooManyCodes.title")}>
          {t("account.signIn.tooManyTries")}
        </Alert>
      ) : null}
      {problem === "tooManyTries" ? (
        <Alert key={problems} tone="warning" title={t("account.signIn.tooManyTries.title")}>
          {t("account.signIn.tooManyTries")}
        </Alert>
      ) : null}
      {problem && typeof problem === "object" ? (
        <Alert key={problems} tone="error" title={problem.failed === "verify" ? t("account.signIn.failed.title") : undefined}>
          {problem.message ?? t("error.unavailable")}
        </Alert>
      ) : null}
    </div>
  )
}
