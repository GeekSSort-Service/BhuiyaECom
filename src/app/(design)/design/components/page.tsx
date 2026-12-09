import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { gallerySections } from "@/shop/gallery/sections"

export const metadata: Metadata = { title: "Component gallery", robots: { index: false, follow: false } }

/** Every shop component in every state, with sample data and no API: the place to look at a component and to run one accessibility check over all. Dev only. */
export default function GalleryPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return (
    <main className="site-main">
      <h1 className="page-title">Component gallery</h1>
      <nav aria-label="Sections">
        <ul role="list" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem 1rem", margin: "0 0 1.5rem", padding: 0, listStyle: "none" }}>
          {gallerySections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`}>{s.title}</a>
            </li>
          ))}
        </ul>
      </nav>
      {gallerySections.map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} style={{ marginBlockEnd: "3rem", paddingBlockStart: "1.5rem", borderBlockStart: "1px solid var(--color-line)" }}>
          <h2 id={`${s.id}-title`} className="font-display text-2xl font-extrabold">{s.title}</h2>
          {s.note ? <p className="mb-4 max-w-[70ch] text-[0.9375rem] text-muted">{s.note}</p> : null}
          {s.render()}
        </section>
      ))}
    </main>
  )
}
