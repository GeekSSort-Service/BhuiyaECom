"use client"
// A promo code: a field and "Apply"; once applied, the code with a way to take it off. Props only: the caller applies and
// removes (the bag page wires the shop's action). Codes are sent trimmed and in capitals. An empty try or the shop's refusal is
// the Field's error (polite, icon and words). Its own <form>, so Enter applies. Inside another form (the checkout) pass `nested`:
// forms cannot nest, so it is a group whose Enter and "Apply" apply the code and never send the outer form.
import { useState } from "react"
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { Field } from "@/shop/ui/Field"
import { Icon } from "@/shop/ui/Icon"
import { TextInput } from "@/shop/ui/TextInput"

export type PromoAnswer = { ok: true } | { ok: false; message: string }

type Props = {
  /** The code on the bag now, or null. */
  code: string | null
  onApply: (code: string) => Promise<PromoAnswer>
  onRemove: () => Promise<void>
  /** It sits inside another form. */
  nested?: boolean
  className?: string
}

export function PromoCodeField({ code, onApply, onRemove, nested, className }: Props) {
  const [value, setValue] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  const apply = async (event: { preventDefault(): void }) => {
    event.preventDefault()
    const wanted = value.trim().toUpperCase()
    if (!wanted) return setError(t("promo.empty"))
    setPending(true)
    try {
      const answer = await onApply(wanted)
      setError(answer.ok ? "" : answer.message)
      if (answer.ok) setValue("")
    } finally {
      setPending(false)
    }
  }

  if (code) {
    const off = async () => {
      setPending(true)
      try {
        await onRemove()
      } finally {
        setPending(false)
      }
    }
    return (
      <div className={cn("flex items-center justify-between gap-3 rounded-md border border-fresh/30 bg-fresh-tint py-1 ps-3 pe-1", className)}>
        <p className="flex items-center gap-2 text-[0.9375rem] font-bold text-fresh-deep">
          <Icon name="check" size={18} />
          {t("promo.applied", { code })}
        </p>
        <Button variant="quiet" size="sm" pending={pending} onClick={off} aria-label={t("promo.remove", { code })}>
          {t("promo.removeShort")}
        </Button>
      </div>
    )
  }

  const field = (
    <Field label={t("promo.label")} error={error || undefined}>
      {(f) => (
        <div className="flex gap-2">
          <TextInput
            {...f}
            name="promo"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="go"
            onKeyDown={nested ? (event) => event.key === "Enter" && void apply(event) : undefined}
            className="min-w-0 flex-1 uppercase placeholder:normal-case"
          />
          <Button type={nested ? "button" : "submit"} variant="secondary" pending={pending} onClick={nested ? apply : undefined}>
            {t("promo.apply")}
          </Button>
        </div>
      )}
    </Field>
  )
  if (nested) return <div className={className}>{field}</div>
  return (
    <form onSubmit={apply} noValidate className={className}>
      {field}
    </form>
  )
}
