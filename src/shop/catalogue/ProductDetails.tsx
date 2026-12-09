// The product's words. A short description is shown as it is (the owner's line breaks kept); a long one goes behind a closed
// "Product details" disclosure (native <details>: no script, find-in-page opens it) so the buy box stays near the top on a phone.
import { t } from "@/shop/i18n/t"
import { Disclosure } from "@/shop/ui/Disclosure"

/** Longer than this (characters) is folded away. About five lines on a phone. */
const LONG = 400

export function ProductDetails({ description }: { description: string | null }) {
  if (!description) return null
  if (description.length <= LONG) return <p className="product-description">{description}</p>
  return (
    <Disclosure summary={t("product.details")} className="w-full">
      <p className="max-w-[65ch] whitespace-pre-line">{description}</p>
    </Disclosure>
  )
}
