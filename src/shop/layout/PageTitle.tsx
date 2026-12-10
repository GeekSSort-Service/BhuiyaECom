import type { ReactNode } from "react"

/** The page's one h1. It is where the skip link lands: focusable by script, not part of the tab order (the `accessibility` guide). */
export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <h1 id="content" tabIndex={-1} className="page-title">
      {children}
    </h1>
  )
}
