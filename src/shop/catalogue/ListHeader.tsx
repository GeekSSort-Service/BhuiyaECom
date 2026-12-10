import { PageTitle } from "@/shop/layout/PageTitle"

/** The top of a list page (deals, a collection, a brand): its one h1 and, when there is one, a short description under it. */
export function ListHeader({ title, description }: { title: string; description?: string | null }) {
  return (
    <header className="list-header">
      <PageTitle>{title}</PageTitle>
      {description ? <p className="list-intro">{description}</p> : null}
    </header>
  )
}
