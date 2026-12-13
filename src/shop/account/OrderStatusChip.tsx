// An order's stage as a small pill: words and a drawn mark, so colour is never the only cue. Server-safe.
import { t } from "@/shop/i18n/t"
import type { OrderStatus } from "@/shop/order/types"
import { cn } from "@/shop/ui/cn"
import { Icon, type IconName } from "@/shop/ui/Icon"

const looks = {
  placed: { look: "border-line-strong bg-card text-ink", icon: "bag" },
  confirmed: { look: "border-brand-strong bg-brand-tint text-brand-deep", icon: "check" },
  on_the_way: { look: "border-accent bg-accent-soft text-ink", icon: "truck" },
  delivered: { look: "border-fresh/40 bg-fresh-tint text-ink", icon: "check" },
  cancelled: { look: "border-sale/30 bg-sale-soft text-sale", icon: "close" },
} as const satisfies Record<OrderStatus, { look: string; icon: IconName }>

export function OrderStatusChip({ status, className }: { status: OrderStatus; className?: string }) {
  const { look, icon } = looks[status]
  return (
    <span data-status={status} className={cn("inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-xs font-bold whitespace-nowrap", look, className)}>
      <Icon name={icon} size={14} />
      {t(`account.status.${status}`)}
    </span>
  )
}
