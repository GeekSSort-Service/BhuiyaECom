"use client"
// The checkout (docs/checkout-flow.md): guest (no account), cash on delivery, one page in numbered sections: details, address,
// delivery, promo code (when the page gives one), payment, review. Phone: the summary first, closed, then the form in one column
// with the place-order button stuck to the bottom; from 64rem the form on the left, the summary sticky on the right. Props in,
// one callback out: `onSubmit(values, total)` places the order with the total the shopper saw (the server says if its prices
// moved) and answers a PlaceResult; nothing here calls the API. While placing, the fields are inert and the button busy (never
// sent twice); a refusal keeps every typed word.
// layout "dialog" (the checkout popup, narrow at any width): one column, the items summary, the promo code and the rider's note
// folded away (each opens when it holds something), the promo code unnumbered, and the button with the total and "You save"
// stuck to the bottom of the popup. `remember` adds the unticked-by-default "Remember my details on this device" box.
import { useId, useRef, useState, type FormEvent } from "react"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { Alert } from "@/shop/ui/Alert"
import { PromoCodeField, type PromoAnswer } from "@/shop/bag/PromoCodeField"
import type { LegalSlug } from "@/shop/pages/legal"
import { Checkbox } from "@/shop/ui/Checkbox"
import { cn } from "@/shop/ui/cn"
import { Disclosure } from "@/shop/ui/Disclosure"
import { AddressFields } from "./AddressFields"
import { CheckoutSection } from "./CheckoutSection"
import { ContactFields } from "./ContactFields"
import { withDelivery } from "./delivery"
import { DeliveryOptionPicker } from "./DeliveryOptionPicker"
import { ErrorSummary } from "./ErrorSummary"
import { LegalLinks } from "./LegalLinks"
import { OrderSummary } from "./OrderSummary"
import { cashOnDelivery } from "./payment"
import { PaymentMethodNote } from "./PaymentMethodNote"
import { PlaceOrderBar } from "./PlaceOrderBar"
import { SummaryRows } from "./SummaryRows"
import type { AddressChoices, CheckoutField, CheckoutSummary, CheckoutValues, DeliveryOption, FieldErrors, PaymentMethod, PhoneRules, PlaceResult } from "./types"
import { useCheckoutForm } from "./useCheckoutForm"
import { fieldOrder } from "./validate"

export type CheckoutFormProps = {
  summary: CheckoutSummary
  options: DeliveryOption[]
  choices: AddressChoices
  /** The country's phone rules (checkout/phone.ts), from shop settings. */
  rules: PhoneRules
  /** Ways to pay; cash on delivery when left out. */
  methods?: PaymentMethod[]
  /** Saved or returned values to start from (a no-JavaScript round trip, a returning shopper). */
  defaults?: Partial<CheckoutValues>
  /** Places the order; `seenTotalMinor` is the total on the button the shopper pressed; `remember` is the box (when shown). */
  onSubmit: (values: CheckoutValues, seenTotalMinor: number, remember?: boolean) => Promise<PlaceResult>
  /** Where it sits: a page (the default) or the checkout popup. */
  layout?: "page" | "dialog"
  /** Shows "Remember my details on this device", ticked when this is true (they said yes before); no box when left out. */
  remember?: boolean
  /** The bag's promo code and its actions; no promo section when left out. */
  promo?: { code: string | null; onApply: (code: string) => Promise<PromoAnswer>; onRemove: () => Promise<void> }
  /** The published legal pages; terms and privacy are linked beside the button. */
  legal?: LegalSlug[]
  /** The delivery option that goes with a province: picked for the shopper as soon as they pick the province (undefined = leave it). */
  deliveryFor?: (province: string) => string | undefined
  /** Told when the shopper picks a delivery option (to price it on the server again). */
  onDeliveryChange?: (id: string) => void
  /** Errors and a message to start with (a server round trip without JavaScript). */
  initialErrors?: FieldErrors
  initialMessage?: string
  /** Busy from outside (the page is moving on to the order). */
  pending?: boolean
  className?: string
}

export function CheckoutForm(props: CheckoutFormProps) {
  const { summary, options, choices, rules, methods = [cashOnDelivery()], defaults = {}, deliveryFor, onDeliveryChange, promo, legal = [], pending, layout = "page", className } = props
  const inDialog = layout === "dialog"
  const rememberBox = useRef<HTMLInputElement>(null)
  const prefix = useId()
  const idFor = (field: CheckoutField) => `${prefix}-${field}`
  const [deliveryId, setDeliveryId] = useState(defaults.deliveryOptionId ?? (options.length === 1 ? options[0]!.id : ""))
  const context = { rules, provinceRequired: choices.provinces.length > 0, cityIsChoice: Boolean(choices.cities?.length), deliveryRequired: options.length > 1 }
  const totals = withDelivery(summary.totals, options.find((o) => o.id === deliveryId))
  const onSubmit = (values: CheckoutValues) =>
    props.remember === undefined ? props.onSubmit(values, totals.totalMinor) : props.onSubmit(values, totals.totalMinor, Boolean(rememberBox.current?.checked))
  const form = useCheckoutForm({ context, onSubmit, initialErrors: props.initialErrors, initialMessage: props.initialMessage })
  const busy = form.placing || Boolean(pending)
  const numberedPromo = promo && !inDialog
  const step = (n: number) => (numberedPromo || n < 4 ? n : n - 1)
  const saved = totals.savedMinor ? t("totals.saved", { amount: formatMoney(totals.savedMinor, totals.currencyCode) }) : undefined
  const total = formatMoney(totals.totalMinor, totals.currencyCode)
  const listed = fieldOrder.flatMap((f): [CheckoutField, string][] => (form.errors[f] ? [[f, form.errors[f]]] : []))

  // a province decides the delivery zone, so picking it also picks the delivery option (the total on the button follows)
  const onInput = (event: FormEvent<HTMLFormElement>) => {
    form.onInput(event)
    const target = event.target
    if (deliveryFor && target instanceof HTMLSelectElement && target.name === "province") {
      const id = deliveryFor(target.value)
      if (id && options.some((o) => o.id === id)) pick(id)
    }
  }

  const pick = (id: string) => {
    setDeliveryId(id)
    form.clear("deliveryOptionId")
    onDeliveryChange?.(id)
  }

  return (
    <div className={cn("grid items-start gap-5", !inDialog && "lg:grid-cols-[minmax(0,1fr)_minmax(20rem,25rem)] lg:gap-8", className)}>
      <OrderSummary summary={{ ...summary, totals }} folded={inDialog} className={inDialog ? undefined : "lg:sticky lg:top-32 lg:col-start-2 lg:row-start-1"} />
      <form noValidate aria-busy={busy || undefined} onSubmit={form.submit} onInput={onInput} onBlur={form.onBlur} className={cn("grid gap-5", !inDialog && "lg:col-start-1 lg:row-start-1")}>
        {form.summaryShown ? <ErrorSummary ref={form.summaryRef} items={listed} idFor={idFor} /> : null}
        {form.message ? (
          <div ref={form.messageRef} tabIndex={-1} className="rounded-lg outline-offset-4">
            <Alert tone="error" title={t("checkout.failed")}>{form.message}</Alert>
          </div>
        ) : null}
        <div inert={busy} className="grid gap-5 transition-opacity duration-180 in-aria-busy:opacity-60">
          <CheckoutSection step={1} title={t("checkout.contact")} hint={t("checkout.guest")}>
            <ContactFields idPrefix={prefix} rules={rules} defaults={defaults} errors={form.errors} />
          </CheckoutSection>
          <CheckoutSection step={2} title={t("checkout.address")}>
            <AddressFields idPrefix={prefix} choices={choices} defaults={defaults} errors={form.errors} foldNote={inDialog} />
            {props.remember === undefined ? null : (
              <Checkbox ref={rememberBox} name="remember" label={t("checkout.remember")} hint={t("checkout.remember.hint")} defaultChecked={props.remember} className="mt-3" />
            )}
          </CheckoutSection>
          <CheckoutSection step={3} title={t("checkout.delivery")}>
            <div id={idFor("deliveryOptionId")}>
              <DeliveryOptionPicker options={options} currencyCode={totals.currencyCode} value={deliveryId} onChange={pick} error={form.errors.deliveryOptionId} />
            </div>
          </CheckoutSection>
          {promo && numberedPromo ? (
            <CheckoutSection step={4} title={t("checkout.promo")}>
              <PromoCodeField nested code={promo.code} onApply={promo.onApply} onRemove={promo.onRemove} />
            </CheckoutSection>
          ) : null}
          {promo && inDialog ? (
            <Disclosure summary={t("checkout.promo.toggle")} defaultOpen={Boolean(promo.code)} className="shadow-none">
              <PromoCodeField nested code={promo.code} onApply={promo.onApply} onRemove={promo.onRemove} className="-ms-10" />
            </Disclosure>
          ) : null}
          <CheckoutSection step={step(5)} title={t("checkout.payment")}>
            <PaymentMethodNote methods={methods} />
          </CheckoutSection>
        </div>
        <CheckoutSection step={step(6)} title={t("checkout.review")}>
          <SummaryRows totals={totals} className={cn("mb-5", !inDialog && "lg:hidden")} />
          <p className="text-center text-sm text-muted text-pretty">{t("checkout.place.note", { total })}</p>
          <LegalLinks published={legal} className="mt-2" />
        </CheckoutSection>
        <PlaceOrderBar total={total} pending={busy} inDialog={inDialog} saved={inDialog ? saved : undefined} />
      </form>
    </div>
  )
}
