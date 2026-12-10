"use client"
// The number a stepper shows for one bag line. A tap shows at once; the bag hears only the last number of a quick run of taps,
// after a short pause (one request instead of five: the server's per-address limits, RULES 6 and the plan's rate-limit note).
// A change still waiting when the control goes away (the drawer closes, the page changes) is sent then, not dropped.
import { useEffect, useRef, useState } from "react"
import { useBag } from "./BagProvider"
import type { BagLine } from "./types"

export const QUANTITY_PAUSE_MS = 400

export function useLineQuantity(line: BagLine | undefined, name: string, onStart?: () => void) {
  const { setQuantity } = useBag()
  const [draft, setDraft] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const waiting = useRef<(() => void) | null>(null)
  const turn = useRef(0)

  useEffect(
    () => () => {
      clearTimeout(timer.current)
      waiting.current?.()
    },
    [],
  )

  const change = (next: number) => {
    if (!line) return
    onStart?.()
    setDraft(next)
    const mine = ++turn.current
    const lineId = line.lineId
    clearTimeout(timer.current)
    waiting.current = () => {
      waiting.current = null
      setSaving(true)
      void setQuantity(lineId, next, name).finally(() => {
        // a newer tap is on its way: keep showing that one
        if (turn.current !== mine) return
        setDraft(null)
        setSaving(false)
      })
    }
    timer.current = setTimeout(() => waiting.current?.(), QUANTITY_PAUSE_MS)
  }

  return { value: draft ?? line?.quantity ?? 0, change, saving: draft !== null || saving }
}
