"use client"
// "Helpful (3)": one vote on a review. The count is what the server last said; after a vote the button thanks the shopper
// and stays pressed (a vote cannot be taken back), and a vote that did not go through says why and can be tried again.
import { useState } from "react"
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import type { HelpfulResult } from "./actions"

type Props = { reviewId: string; count: number; vote: (reviewId: string) => Promise<HelpfulResult> }

export function HelpfulButton({ reviewId, count, vote }: Props) {
  const [shown, setShown] = useState(count)
  const [state, setState] = useState<"idle" | "sending" | "done">("idle")
  const [problem, setProblem] = useState<string | null>(null)

  const press = async () => {
    setState("sending")
    setProblem(null)
    const result = await vote(reviewId)
    if (result.ok) {
      setShown(result.helpful)
      setState("done")
    } else {
      setProblem(result.message)
      setState("idle")
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="secondary" size="sm" disabled={state !== "idle"} onClick={press}>
        {t("reviews.helpful.count", { n: shown })}
      </Button>
      <p role="status" className="m-0 text-sm text-muted">
        {state === "done" ? t("reviews.helpful.thanks") : problem}
      </p>
    </div>
  )
}
