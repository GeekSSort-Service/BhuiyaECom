// Joins class names for the shop's components; a later Tailwind class wins over an earlier one for the same property, so a
// caller's `className` can override a component's look. The shop's own @theme names (tokens.css) are taught to the merger,
// or it would keep both `rounded-pill` and `rounded-lg`. Same idea as the admin's helper; the two stay separate (RULES 5).
import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

const merge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ["pill"],
      shadow: ["card", "raised", "overlay", "button"],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs))
}
