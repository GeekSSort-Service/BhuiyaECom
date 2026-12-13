// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import type { Review } from "./review"
import { ReviewItem } from "./ReviewItem"

const review: Review = {
  id: "rev_1", name: "Ana K", rating: 4, title: "Lovely rice", body: "Cooks well and tastes good.\nWill buy again.",
  images: ["https://shop/a.jpg", "https://shop/b.jpg"], helpful: 3, verified: true, reply: "Thank you, Ana!", createdAt: "2026-12-01T03:00:00Z",
}

describe("ReviewItem", () => {
  it("is one article: who, the stars in words, the day in the shop's time, the headline and the words", () => {
    render(<ReviewItem review={review} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" />)
    const item = screen.getByRole("article")
    expect(item).toHaveAccessibleName("Lovely rice")
    expect(screen.getByText("Ana K")).toBeInTheDocument()
    expect(screen.getByText("4 out of 5")).toBeInTheDocument() // heard by a screen reader
    expect(screen.getByText("1 Dec 2026")).toBeInTheDocument() // 3am UTC is 1pm in Port Moresby: still the 1st
    expect(screen.getByText(/Cooks well and tastes good\./)).toBeInTheDocument()
  })

  it("says the day by the shop's clock, not the server's: 20:00 UTC is already tomorrow in Port Moresby", () => {
    render(<ReviewItem review={{ ...review, createdAt: "2026-12-01T20:00:00Z" }} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" />)
    expect(screen.getByText("2 Dec 2026")).toBeInTheDocument()
  })

  it("marks a review by someone who bought it, with words", () => {
    render(<ReviewItem review={review} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" />)
    expect(screen.getByText("Bought here")).toBeInTheDocument()
    render(<ReviewItem review={{ ...review, id: "rev_2", verified: false }} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" />)
    expect(screen.getAllByText("Bought here")).toHaveLength(1)
  })

  it("names the article by the first words of the review when there is no headline", () => {
    render(<ReviewItem review={{ ...review, title: null }} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" />)
    expect(screen.getByRole("article")).toHaveAccessibleName("Review by Ana K")
  })

  it("shows the customer's pictures as links to the full size, with a name for each", () => {
    render(<ReviewItem review={review} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" />)
    const links = screen.getAllByRole("link", { name: /photo \d of 2 from Ana K/i })
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://shop/a.jpg", "https://shop/b.jpg"])
  })

  it("shows the shop's reply under the review", () => {
    render(<ReviewItem review={review} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" />)
    expect(screen.getByText("Reply from Bhuiya")).toBeInTheDocument()
    expect(screen.getByText("Thank you, Ana!")).toBeInTheDocument()
  })

  it("counts helpful votes as plain words when it cannot take a vote", () => {
    render(<ReviewItem review={review} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" />)
    expect(screen.getByText("3 found this helpful")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /helpful/i })).not.toBeInTheDocument()
  })

  it("takes a vote: the button says Helpful with the count, then thanks and the new count, and cannot be pressed twice", async () => {
    const vote = vi.fn().mockResolvedValue({ ok: true, helpful: 4 })
    const user = userEvent.setup()
    render(<ReviewItem review={review} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" vote={vote} />)
    await user.click(screen.getByRole("button", { name: "Helpful (3)" }))
    expect(vote).toHaveBeenCalledWith("rev_1")
    expect(await screen.findByText("Thanks for telling us")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Helpful (4)" })).toBeDisabled()
  })

  it("says in words when the vote did not go through, and lets the shopper try again", async () => {
    const vote = vi.fn().mockResolvedValue({ ok: false, error: "rate_limited", message: "Try again in a few minutes." })
    const user = userEvent.setup()
    render(<ReviewItem review={review} timeZone="Pacific/Port_Moresby" shopName="Bhuiya" vote={vote} />)
    await user.click(screen.getByRole("button", { name: "Helpful (3)" }))
    expect(await screen.findByText("Try again in a few minutes.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Helpful (3)" })).toBeEnabled()
  })
})
