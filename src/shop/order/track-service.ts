import "server-only"
import { storePost, type StoreCall } from "@/shop/api/client"
import { StoreApiError } from "@/shop/api/errors"
import { toTracked, trackBody, type StoreTracked } from "./track"
import type { TrackQuery, TrackResult } from "./types"

/** Guest tracking: the order's number and the phone it was placed with. A wrong phone and an unknown number are one answer, "notFound". */
export function createTrackService(call: StoreCall) {
  return {
    async track(query: TrackQuery): Promise<TrackResult> {
      const body = trackBody(query)
      if (!body) return { kind: "notFound" }
      try {
        const answer = await storePost<{ order: StoreTracked }>("/store/kc/track", body, call)
        return { kind: "found", order: toTracked(answer.order) }
      } catch (error) {
        if (error instanceof StoreApiError) {
          if (error.kind === "rate_limited") return { kind: "rateLimited" }
          if (error.kind === "not_found" || error.kind === "invalid") return { kind: "notFound" }
        }
        return { kind: "error" }
      }
    },
  }
}
