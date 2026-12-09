// How the shopper pays. One way (cash on delivery at launch, D7) is a plain statement with a drawn note of money, not a radio
// button with nothing else to pick; the id still goes with the form, hidden. More than one way becomes a RadioGroup, the first
// picked. Server-safe.
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { RadioGroup } from "@/shop/ui/RadioGroup"
import { Mark } from "./marks"
import type { PaymentMethod } from "./types"

type Props = {
  methods: PaymentMethod[]
  /** The form name (default "paymentMethodId"). */
  name?: string
  className?: string
}

export function PaymentMethodNote({ methods, name = "paymentMethodId", className }: Props) {
  const [only] = methods
  if (methods.length > 1 || !only) {
    return (
      <RadioGroup
        legend={t("checkout.pay.legend")}
        name={name}
        defaultValue={only?.id}
        options={methods.map((m) => ({ value: m.id, label: m.label, hint: m.text }))}
        className={className}
      />
    )
  }
  return (
    <div className={cn("flex items-start gap-3.5 rounded-lg border border-fresh/30 bg-fresh-tint p-4 text-ink", className)}>
      <input type="hidden" name={name} value={only.id} />
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-card text-fresh-deep shadow-card forced-colors:border">
        <Mark name="cash" size={24} />
      </span>
      <span className="grid gap-0.5 self-center">
        <span className="font-bold leading-snug">{only.label}</span>
        {only.text ? <span className="text-[0.9375rem] leading-snug text-fresh-deep">{only.text}</span> : null}
      </span>
    </div>
  )
}
