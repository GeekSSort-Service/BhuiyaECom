// Gallery entries for orders (src/shop/order): the confirmation (placed, no name, cancelled, no access), the status timeline
// at every step and cancelled, and the tracking form idle, found, not found and rate-limited. Registered in sections.tsx.
import { OrderConfirmation, OrderUnavailable } from "@/shop/order/OrderConfirmation"
import { OrderStatusTimeline } from "@/shop/order/OrderStatusTimeline"
import { orderView, trackSteps } from "@/shop/testing/checkout"
import { Group } from "./basics-actions"
import { TrackDemo } from "./checkout-demos"
import type { GallerySection } from "./sections"

const zone = "Pacific/Port_Moresby"
const Card = ({ children }: { children: React.ReactNode }) => <div className="w-full rounded-xl border border-line bg-card p-5 shadow-card">{children}</div>

export const orderSections: GallerySection[] = [
  {
    id: "order-confirmation",
    title: "Order confirmation",
    note: "Placed: thanks by first name, the number to copy, print, what happens next (masked phone), items, totals and delivery details.",
    render: () => <OrderConfirmation order={orderView()} timeZone={zone} titleAs="h2" shopHref="#order-confirmation" trackHref="#track-order" />,
  },
  {
    id: "order-cancelled",
    title: "Order confirmation: cancelled and no access",
    note: "Cancelled: plain words, no promises. No access: never says whether the order exists; offers tracking.",
    render: () => (
      <div className="grid gap-8">
        <OrderConfirmation order={orderView({ status: "cancelled", phoneMasked: null })} timeZone={zone} titleAs="h2" shopHref="#order-cancelled" />
        <OrderUnavailable trackHref="#track-order" />
      </div>
    ),
  },
  {
    id: "order-timeline",
    title: "Order status timeline",
    note: "Each step: done (tick), now (halo + Now), not yet (ring + words), cancelled (cross). Down on a phone, across in a box 42rem or wider.",
    render: () => (
      <div className="grid gap-6">
        {[1, 2, 3, 4].map((done) => (
          <Group key={done} title={`${done} of 4 done`}>
            <Card><OrderStatusTimeline steps={trackSteps(done)} timeZone={zone} /></Card>
          </Group>
        ))}
        <Group title="Cancelled after it was confirmed">
          <Card><OrderStatusTimeline steps={trackSteps(2)} cancelled cancelledAt="2026-12-09T05:00:00Z" timeZone={zone} /></Card>
        </Group>
        <Group title="Narrow box (always up and down)">
          <div className="w-80 max-w-full"><Card><OrderStatusTimeline steps={trackSteps(3)} timeZone={zone} /></Card></div>
        </Group>
      </div>
    ),
  },
  {
    id: "track-order",
    title: "Track an order",
    note: "Idle; found (with a courier); found but cancelled; not found (the same words for a wrong number and a wrong phone); too many tries.",
    render: () => (
      <div className="grid max-w-3xl gap-8">
        <Group title="Idle"><div className="w-full"><TrackDemo /></div></Group>
        <Group title="Found"><div className="w-full"><TrackDemo result="found" /></div></Group>
        <Group title="Found, cancelled"><div className="w-full"><TrackDemo result="cancelled" /></div></Group>
        <Group title="Not found"><div className="w-full"><TrackDemo result="notFound" /></div></Group>
        <Group title="Too many tries"><div className="w-full"><TrackDemo result="rateLimited" /></div></Group>
      </div>
    ),
  },
]
