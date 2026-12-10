"use client"
// The bag as a page (/cart): the same lines, stepper and totals as the drawer, wide enough for a promo code and a clear way on to
// checkout. From 64rem the summary sits beside the lines and stays in view. Props-free: it reads the shopper's bag.
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import { EmptyState } from "@/shop/ui/EmptyState"
import { BagLine } from "./BagLine"
import { useBag } from "./BagProvider"
import { bagTotals } from "./totals"
import { PromoCodeField } from "./PromoCodeField"
import { Totals } from "./TotalsSummary"

export function BagPageView() {
  const { bag, applyPromo, removePromo } = useBag()
  const empty = bag.lines.length === 0
  if (empty) {
    return (
      <>
        <h1 id="content" tabIndex={-1} className="page-title">
          {t("bag.name")}
        </h1>
        <EmptyState
          title={t("bag.empty.title")}
          text={t("bag.empty.text")}
          action={
            <Button href="/" icon="leaf">
              {t("bag.empty.action")}
            </Button>
          }
        />
      </>
    )
  }
  return (
    <>
      <h1 id="content" tabIndex={-1} className="page-title">
        {t("bag.title", { n: bag.count })}
      </h1>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8">
        <ul role="list" aria-label={t("bag.name")} className="divide-y divide-line rounded-lg border border-line bg-card px-4">
          {bag.lines.map((line) => (
            <BagLine key={line.lineId} line={line} currencyCode={bag.currencyCode} />
          ))}
        </ul>
        <aside aria-label={t("totals.label")} className="grid gap-4 rounded-lg border border-line bg-card p-4 lg:sticky lg:top-32">
          <PromoCodeField code={bag.promoCode} onApply={applyPromo} onRemove={removePromo} />
          <Totals totals={bagTotals(bag)} />
          <Button href="/checkout" iconEnd="chevron-right" full className="min-h-13 text-base">
            {t("bag.checkout")}
          </Button>
          <Button href="/" variant="quiet" full>
            {t("bag.keepShopping")}
          </Button>
        </aside>
      </div>
    </>
  )
}
