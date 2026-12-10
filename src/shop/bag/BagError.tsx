// A refusal shown beside the control that caused it ("Sorry, an item in your bag is out of stock."): an icon and words in sale
// red (6.04 on white), never colour alone. Not a live region: the shop's announcer has already said it once.
import { Icon } from "@/shop/ui/Icon"
import { cn } from "@/shop/ui/cn"

export function BagError({ text, className }: { text?: string; className?: string }) {
  if (!text) return null
  return (
    <p className={cn("flex items-start gap-1.5 text-[0.8125rem] font-semibold leading-snug text-sale", className)}>
      <Icon name="alert" size={16} className="mt-px" />
      <span>{text}</span>
    </p>
  )
}
