import preview from "../../../.storybook/preview"
import { expect, waitFor } from "storybook/test"
import { departmentTree } from "@/shop/testing/shell-fixtures"
import { HeroAisles } from "./HeroAisles"

// Wide screens only (the list is hidden below 64rem; phones get the tiles and the header's sheet). The fly-out is a real
// popover, anchored to the list, so the stories open it with the button or a resting pointer.
const meta = preview.meta({
  title: "Home/HeroAisles",
  component: HeroAisles,
  tags: ["ai-generated"],
  args: { categories: departmentTree },
  globals: { viewport: { value: "desktop", isRotated: false } },
  decorators: [
    (Story) => (
      <div className="hero grid min-h-[34rem] grid-cols-[18rem_minmax(0,1fr)] gap-4 p-4">
        <Story />
        <div className="rounded-xl bg-brand-tint" />
      </div>
    ),
  ],
})

const panelOf = (canvasElement: HTMLElement, name: string) =>
  canvasElement.ownerDocument.getElementById(canvasElement.querySelector(`[aria-label="${name}: sub-categories"]`)?.getAttribute("aria-controls") ?? "")

/** All 12 departments as compact rows, each with its drawing and a chevron for its sub-categories. */
export const Closed = meta.story({
  play: async ({ canvas }) => {
    const nav = canvas.getByRole("navigation", { name: "Browse categories" })
    await expect(nav).toBeVisible()
    await expect(canvas.getByRole("link", { name: "Clothing, School & Toys" })).toBeVisible()
    await expect(canvas.getAllByRole("button", { expanded: false })).toHaveLength(12)
  },
})

/** The button opens the fly-out (touch and keyboard use it too); the same button closes it again. */
export const OpenWithButton = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    const button = canvas.getByRole("button", { name: "Drinks: sub-categories" })
    await userEvent.click(button)
    await waitFor(() => expect(panelOf(canvasElement, "Drinks")?.matches(":popover-open")).toBe(true))
    await expect(button).toHaveAttribute("aria-expanded", "true")
    await waitFor(() => expect(canvas.getByRole("link", { name: "Juice & Cordial" })).toBeVisible())
    await expect(canvas.getByRole("link", { name: "See all Drinks" })).toHaveAttribute("href", "/category/drinks")
  },
})

/** A resting pointer previews the fly-out; moving away closes it. */
export const HoverPreview = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    const row = canvas.getByRole("link", { name: "Health, Beauty & Baby" })
    await userEvent.hover(row)
    await waitFor(() => expect(panelOf(canvasElement, "Health, Beauty & Baby")?.matches(":popover-open")).toBe(true))
    await waitFor(() => expect(canvas.getByRole("link", { name: "Hair Care" })).toBeVisible())
    await userEvent.unhover(row)
    await waitFor(() => expect(panelOf(canvasElement, "Health, Beauty & Baby")?.matches(":popover-open")).toBe(false))
  },
})

/** A department with no sub-categories yet is a plain link, without a chevron. */
export const WithoutSubcategories = meta.story({
  args: { categories: [...departmentTree.slice(0, 3), { id: "pcat_new", name: "New Department", handle: "new-department", children: [] }] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "New Department" })).toHaveAttribute("href", "/category/new-department")
    await expect(canvas.queryByRole("button", { name: "New Department: sub-categories" })).toBeNull()
  },
})
