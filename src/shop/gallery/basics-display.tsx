// Gallery entries for the UI basics that show a product's state or the way around (src/shop/ui): the quantity stepper,
// badges, flags, stock, chips, breadcrumbs and product pictures. Every state side by side. Registered in sections.tsx.
import { sampleImage } from "@/shop/testing/fixtures"
import { Badge } from "@/shop/ui/Badge"
import { Breadcrumb } from "@/shop/ui/Breadcrumb"
import { ChipLink } from "@/shop/ui/Chip"
import { DiscountFlag } from "@/shop/ui/DiscountFlag"
import { ProductImage } from "@/shop/ui/ProductImage"
import { StockNotice } from "@/shop/ui/StockNotice"
import { Group, Sample } from "./basics-actions"
import { ChipDemo, StepperDemo } from "./demos"
import type { GallerySection } from "./sections"

export const displaySections: GallerySection[] = [
  {
    id: "quantity-stepper",
    title: "Quantity stepper",
    note: "At the minimum, in the middle, at the maximum (the hint is read out), remove mode (min 0), pending, disabled. Arrow keys step; type a number.",
    render: () => (
      <Group title="States (press, type, use the arrow keys)">
        <Sample caption="at min (1)"><StepperDemo start={1} max={5} label="Rice sample" /></Sample>
        <Sample caption="middle"><StepperDemo start={3} max={5} label="Milk sample" /></Sample>
        <Sample caption="at max: hint"><StepperDemo start={5} max={5} label="Banana sample" /></Sample>
        <Sample caption="remove mode at 1 (min 0)"><StepperDemo start={1} min={0} max={5} label="Tea sample" /></Sample>
        <Sample caption="pending (saving)"><StepperDemo start={2} max={5} label="Bread sample" pending /></Sample>
        <Sample caption="disabled"><StepperDemo start={1} max={5} label="Eggs sample" disabled /></Sample>
      </Group>
    ),
  },
  {
    id: "badges-and-stock",
    title: "Badges, discount flag, stock",
    note: "A word and a drawn mark every time, never colour alone. The flag hangs from the picture's top edge.",
    render: () => (
      <>
        <Group title="Badges">
          <Badge tone="new" />
          <Badge tone="top-seller" />
          <Badge tone="most-picked" />
          <Badge tone="neutral">Local</Badge>
        </Group>
        <Group title="Discount flag and badge on a picture">
          <div className="relative w-44">
            <ProductImage src={sampleImage("Banana", "#FFD23F")} alt="Banana sample" />
            <DiscountFlag text="K5 OFF" className="absolute top-0 start-3" />
            <Badge tone="new" className="absolute top-2 end-2" />
          </div>
          <div className="relative w-44">
            <ProductImage src={sampleImage("Rice", "#E8D2A6")} alt="Rice sample" />
            <DiscountFlag text="20% OFF" className="absolute top-0 start-3" />
            <Badge tone="most-picked" className="absolute top-2 end-2" />
          </div>
        </Group>
        <Group title="Stock">
          <StockNotice state="in" />
          <StockNotice state="low" left={3} />
          <StockNotice state="out" />
        </Group>
      </>
    ),
  },
  {
    id: "chips",
    title: "Chips",
    note: "Filter chips (toggle buttons) and category chips (links). Chosen = tangerine fill, a tick and bold words.",
    render: () => (
      <>
        <Group title="Toggle (press them)">
          <ChipDemo labels={["Organic", "On sale", "Local", "Gluten free"]} on={["On sale"]} />
        </Group>
        <Group title="Links (the current page is marked)">
          <nav aria-label="Sample categories" className="flex flex-wrap gap-1">
            <ChipLink href="#chips" current>All</ChipLink>
            <ChipLink href="#chips">Rice</ChipLink>
            <ChipLink href="#chips">Oil</ChipLink>
            <ChipLink href="#chips">Fresh fish</ChipLink>
          </nav>
        </Group>
      </>
    ),
  },
  {
    id: "breadcrumb",
    title: "Breadcrumb",
    note: "Ancestors as links, the current page last (ink, bold, aria-current). A step with no address is plain words.",
    render: () => (
      <div className="grid gap-2">
        <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Rice and grains", href: "#breadcrumb" }, { label: "Basmati rice sample, 5 kg bag", href: "#breadcrumb" }]} />
        <Breadcrumb label="Order trail" items={[{ label: "Home", href: "/" }, { label: "Your orders", href: "#breadcrumb" }, { label: "Order 1042" }]} />
      </div>
    ),
  },
  {
    id: "product-image",
    title: "Product image",
    note: "A picture (fixed size, lazy unless priority) and the tinted frame with the drawn bag when there is none.",
    render: () => (
      <Group title="With and without a picture">
        <Sample caption="picture"><div className="w-40"><ProductImage src={sampleImage("Milk", "#9CC8F0")} alt="Milk sample" /></div></Sample>
        <Sample caption="priority picture"><div className="w-40"><ProductImage src={sampleImage("Tea", "#2E7D32")} alt="Tea sample" priority /></div></Sample>
        <Sample caption="no picture"><div className="w-40"><ProductImage src={null} alt="A product with no picture" /></div></Sample>
      </Group>
    ),
  },
]
