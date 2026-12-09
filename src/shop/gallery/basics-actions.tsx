// Gallery entries for the UI basics that act or tell (src/shop/ui): buttons, alerts, the live region, empty states and
// skeletons. Every state side by side. Registered in sections.tsx.
import type { ReactNode } from "react"
import { Alert } from "@/shop/ui/Alert"
import { Button } from "@/shop/ui/Button"
import { EmptyState } from "@/shop/ui/EmptyState"
import { IconButton } from "@/shop/ui/IconButton"
import { Skeleton } from "@/shop/ui/Skeleton"
import { Spinner } from "@/shop/ui/Spinner"
import { AnnounceDemo } from "./demos"
import type { GallerySection } from "./sections"

/** One labelled sample. */
export const Sample = ({ caption, children }: { caption: string; children: ReactNode }) => (
  <div className="flex flex-col items-start gap-1.5">
    {children}
    <span className="text-xs font-semibold text-muted">{caption}</span>
  </div>
)
export const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="mt-6 first:mt-2">
    <h3 className="mb-3 font-display text-base font-extrabold text-ink">{title}</h3>
    <div className="flex flex-wrap items-start gap-x-6 gap-y-4">{children}</div>
  </div>
)

const variants = ["primary", "secondary", "quiet"] as const

function ButtonRow({ size }: { size: "md" | "sm" }) {
  return variants.map((variant) => (
    <div key={variant} className="flex flex-wrap items-start gap-x-6 gap-y-4 basis-full">
      <Sample caption={`${variant} ${size}`}><Button variant={variant} size={size}>Add to bag</Button></Sample>
      <Sample caption="with icon"><Button variant={variant} size={size} icon="plus">Add to bag</Button></Sample>
      <Sample caption="pending"><Button variant={variant} size={size} pending>Add to bag</Button></Sample>
      <Sample caption="disabled"><Button variant={variant} size={size} disabled>Add to bag</Button></Sample>
      <Sample caption="link"><Button variant={variant} size={size} href="#buttons" iconEnd="chevron-right">See all</Button></Sample>
    </div>
  ))
}

export const actionSections: GallerySection[] = [
  {
    id: "buttons",
    title: "Buttons",
    note: "Primary / secondary / quiet, medium and small, each at rest, with an icon, pending (busy, keeps focus), disabled, and as a link. Small ones keep a 44 px touch target.",
    render: () => (
      <>
        <Group title="Medium"><ButtonRow size="md" /></Group>
        <Group title="Small"><ButtonRow size="sm" /></Group>
        <Group title="Full width (card add button)">
          <div className="w-64"><Button full icon="bag">Add to bag</Button></div>
          <div className="w-64"><Button full pending>Add to bag</Button></div>
        </Group>
        <Group title="On the tangerine bar (className override: espresso fill, ink focus ring)">
          <div className="flex gap-3 rounded-xl bg-brand p-4">
            <Button className="bg-ink text-white shadow-none not-disabled:not-aria-busy:hover:bg-night focus-visible:outline-ink">Sign in</Button>
            <Button variant="secondary" className="border-transparent focus-visible:outline-ink">Delivery slot</Button>
          </div>
        </Group>
        <Group title="Icon buttons (44 x 44)">
          <Sample caption="quiet"><IconButton label="Close" icon="close" /></Sample>
          <Sample caption="secondary"><IconButton label="Remove Rice sample" icon="trash" variant="secondary" /></Sample>
          <Sample caption="primary"><IconButton label="Add one Rice sample" icon="plus" variant="primary" /></Sample>
          <Sample caption="toggle, on"><IconButton label="Save Rice sample for later" icon="heart" pressed /></Sample>
          <Sample caption="toggle, off"><IconButton label="Save Milk sample for later" icon="heart" pressed={false} variant="secondary" /></Sample>
          <Sample caption="disabled"><IconButton label="Next page" icon="chevron-right" variant="secondary" disabled /></Sample>
        </Group>
        <Group title="Spinners">
          <Sample caption="sm"><span className="text-brand-deep"><Spinner size="sm" /></span></Sample>
          <Sample caption="md"><span className="text-brand-deep"><Spinner /></span></Sample>
          <Sample caption="lg, standalone with a label"><span className="text-brand-deep"><Spinner size="lg" label="Loading the sample list" /></span></Sample>
        </Group>
      </>
    ),
  },
  {
    id: "alerts",
    title: "Alerts and announcements",
    note: "Info and success are polite (status); warning and error interrupt (alert). Tone = colour + icon + words. The live region below speaks bag changes.",
    render: () => (
      <div className="grid max-w-3xl gap-3">
        <Alert tone="info">Orders placed before 2 pm are packed the same day.</Alert>
        <Alert tone="success" title="Order placed">We have your order and will call before delivery.</Alert>
        <Alert tone="warning" title="Some items are running low">Only 2 left of Banana sample; you can still order them.</Alert>
        <Alert tone="error" title="We could not place your order" action={<Button variant="secondary" size="sm">Try again</Button>}>
          The shop is having trouble right now. Your bag is safe.
        </Alert>
        <AnnounceDemo />
      </div>
    ),
  },
  {
    id: "empty-and-loading",
    title: "Empty states and skeletons",
    note: "The drawn bag (default) or an icon, a line of help, a way on. Skeletons: a shimmer only when motion is allowed; hidden from screen readers.",
    render: () => (
      <>
        <div className="grid gap-4 md:grid-cols-2">
          <EmptyState title="Your bag is empty" text="Fresh fruit, rice and everyday things are a tap away." action={<Button href="#empty-and-loading">Start shopping</Button>} />
          <EmptyState icon="search" title="No products found" text="Check the spelling or try fewer words." />
        </div>
        <Group title="Skeleton: card x 3, line x 3, block">
          <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2.5">
            <Skeleton shape="card" count={3} />
          </div>
          <div className="w-full max-w-md"><Skeleton shape="line" count={3} /></div>
          <div className="w-full max-w-xl"><Skeleton shape="block" /></div>
        </Group>
      </>
    ),
  },
]
