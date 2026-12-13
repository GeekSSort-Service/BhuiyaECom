// A read that every page makes (the footer, the offer row), kept for a minute for the whole server, not once per visitor.
// A failed read gives the fallback, is not kept (a hiccup must not hide a part for a minute) and never throws.

const CACHE_MS = 60_000

export function cachedRead<T>(read: () => Promise<T>, fallback: T, now: () => number, onError?: (error: unknown) => void): () => Promise<T> {
  let kept: { at: number; value: T } | null = null
  return async () => {
    if (kept && now() - kept.at < CACHE_MS) return kept.value
    try {
      const value = await read()
      kept = { at: now(), value }
      return value
    } catch (error) {
      onError?.(error)
      return fallback
    }
  }
}
