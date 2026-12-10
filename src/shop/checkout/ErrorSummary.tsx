// The list of what to fix, at the top of the form after a failed submit (GOV.UK pattern, the forms guide: "move focus to the
// first invalid field or an error summary"). The form focuses its box (tabIndex -1), so the screen reader reads the title and
// the list; each item is a link that moves the focus into its field (the first input of a group), not only the scroll.
import type { MouseEvent, Ref } from "react"
import { t } from "@/shop/i18n/t"
import { Alert } from "@/shop/ui/Alert"
import type { CheckoutField } from "./types"

type Props = {
  items: [CheckoutField, string][]
  /** The id of the field's control, or of a box around a group of radios. */
  idFor: (field: CheckoutField) => string
  ref?: Ref<HTMLDivElement>
}

function jump(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const box = document.getElementById(id)
  const target = box?.matches("input, select, textarea") ? box : box?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea")
  if (!target) return
  event.preventDefault()
  target.focus()
}

export function ErrorSummary({ items, idFor, ref }: Props) {
  const title = items.length === 1 ? t("checkout.errors.one") : t("checkout.errors.many", { n: items.length })
  return (
    <div ref={ref} tabIndex={-1} className="rounded-lg outline-offset-4">
      <Alert tone="error" title={title}>
        <ul className="mt-1.5 grid gap-1.5">
          {items.map(([field, words]) => (
            <li key={field}>
              <a
                href={`#${idFor(field)}`}
                onClick={(event) => jump(event, idFor(field))}
                className="inline-flex min-h-6 items-center font-semibold text-sale underline decoration-1 underline-offset-3 hover:decoration-2"
              >
                {words}
              </a>
            </li>
          ))}
        </ul>
      </Alert>
    </div>
  )
}
