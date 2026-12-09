"use client"
// The bag drawer: the Sheet from the end edge (a modal <dialog>: focus, Esc, back gesture, backdrop, scroll lock come from it),
// titled "Your bag (3)". The lines scroll; the summary and the ways on (the bag page, checkout) stay in view under them. Empty:
// a friendly empty state with a way back to the shop. A refusal is shown on the line that asked; one from elsewhere (a card's
// "Add to bag" while the shop was down) is an Alert at the top. Opened by BagButton, BagBar and BagFloat; never opens by itself
// after an add (owner decision: the count changes and the announcer speaks instead).
import { t } from "@/shop/i18n/t"
import { Alert } from "@/shop/ui/Alert"
import { Button } from "@/shop/ui/Button"
import { EmptyState } from "@/shop/ui/EmptyState"
import { Sheet } from "@/shop/ui/Sheet"
import { BagLine } from "./BagLine"
import { useBag } from "./BagProvider"
import { useBagUi } from "./BagUi"
import { bagTotals } from "./totals"
import { Totals } from "./TotalsSummary"
import { BAG_PAGE } from "./opener"

export function BagDrawer() {
  const { bag, error } = useBag()
  const { drawerOpen, closeDrawer, actor } = useBagUi()
  const empty = bag.lines.length === 0
  const elsewhere = error && !actor?.startsWith("line:")
  return (
    <Sheet
      open={drawerOpen}
      onClose={closeDrawer}
      side="end"
      title={t("bag.title", { n: bag.count })}
      footer={
        empty ? undefined : (
          <div className="grid gap-3">
            <Totals totals={bagTotals(bag)} />
            <div className="flex gap-2.5">
              <Button href={BAG_PAGE} variant="secondary" className="flex-1">
                {t("bag.view")}
              </Button>
              <Button href="/checkout" iconEnd="chevron-right" className="flex-[1.4]">
                {t("bag.checkout")}
              </Button>
            </div>
          </div>
        )
      }
    >
      {elsewhere ? (
        <Alert tone="error" title={t("bag.problem")} className="mb-2">
          {error}
        </Alert>
      ) : null}
      {empty ? (
        <EmptyState
          title={t("bag.empty.title")}
          text={t("bag.empty.text")}
          action={
            <Button href="/" icon="leaf">
              {t("bag.empty.action")}
            </Button>
          }
          className="mt-2 border-none"
        />
      ) : (
        <ul role="list" className="-my-2 divide-y divide-line">
          {bag.lines.map((line) => (
            <BagLine key={line.lineId} line={line} currencyCode={bag.currencyCode} />
          ))}
        </ul>
      )}
    </Sheet>
  )
}
