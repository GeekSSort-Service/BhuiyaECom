// The product's words and facts, under the pictures and the buy box, as three parts the shopper can jump between:
//   About this product (the owner's text, highlights, who it is for, how to use it),
//   Product details (ingredients, the facts we know, a warning in a box),
//   Questions and answers (native disclosures).
// A part with nothing in it is not drawn; with fewer than two parts there is no jump list.
import type { ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import { Disclosure } from "@/shop/ui/Disclosure"
import type { ProductDetail } from "./detail"

type Fact = [name: string, value: string]

function facts(product: ProductDetail): Fact[] {
  const { about } = product
  const list: Array<Fact | null> = [
    product.categories.length > 0 ? [t("product.fact.category"), product.categories.map((c) => c.name).join(", ")] : null,
    product.hasChoice ? [t("product.fact.options"), product.variants.map((v) => v.title).join(", ")] : null,
    about.netQty ? [t("product.fact.pack"), about.netQty] : null,
    about.origin ? [t("product.fact.origin"), about.origin] : null,
    about.importer ? [t("product.fact.importer"), about.importer] : null,
    about.batch ? [t("product.fact.batch"), about.batch] : null,
    product.sku ? [t("product.fact.code"), product.sku] : null,
  ]
  return list.filter((fact): fact is Fact => fact !== null)
}

type Props = {
  product: ProductDetail
  /** More parts of the page that come after these (the reviews): their jump-list entries, and the parts themselves as children. */
  more?: Array<{ id: string; label: string }>
  children?: ReactNode
}

export function ProductDetails({ product, more = [], children }: Props) {
  const { about } = product
  const factList = facts(product)
  const hasAbout = !!product.description || about.highlights.length + about.who.length + about.howToUse.length > 0
  const hasDetails = about.ingredients.length + about.warnings.length + factList.length > 0
  const hasQuestions = about.faq.length > 0
  const parts = [
    hasAbout ? { id: "product-about", label: t("product.about") } : null,
    hasDetails ? { id: "product-facts", label: t("product.details") } : null,
    hasQuestions ? { id: "product-questions", label: t("product.questions") } : null,
  ].filter((part): part is { id: string; label: string } => part !== null)
  parts.push(...more)
  if (parts.length === 0) return null

  return (
    <div className="product-more">
      {parts.length > 1 ? (
        <nav className="product-nav" aria-label={t("product.nav")}>
          {parts.map((part) => (
            <a key={part.id} href={`#${part.id}`}>
              {part.label}
            </a>
          ))}
        </nav>
      ) : null}
      {hasAbout ? (
        <section id="product-about" aria-labelledby="product-about-title">
          <h2 id="product-about-title">{t("product.about")}</h2>
          {product.description ? <p className="product-description">{product.description}</p> : null}
          {about.highlights.length > 0 ? (
            <ul className="product-highlights">
              {about.highlights.map((h) => (
                <li key={h.text}>
                  {h.title ? <strong>{h.title}</strong> : null}
                  <span>{h.text}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {about.who.length > 0 ? (
            <>
              <h3>{t("product.who")}</h3>
              {about.who.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </>
          ) : null}
          {about.howToUse.length > 0 ? (
            <>
              <h3>{t("product.howTo")}</h3>
              <ul className="product-steps">
                {about.howToUse.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}
      {hasDetails ? (
        <section id="product-facts" aria-labelledby="product-facts-title">
          <h2 id="product-facts-title">{t("product.details")}</h2>
          {about.ingredients.length > 0 ? (
            <>
              <h3>{t("product.ingredients")}</h3>
              <ul className="product-ingredients">
                {about.ingredients.map((i) => (
                  <li key={i.name}>
                    <strong>{i.name}</strong>
                    {i.note ? <span>{i.note}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {factList.length > 0 ? (
            <dl className="product-facts">
              {factList.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {about.warnings.length > 0 ? (
            <div role="note" className="product-warning">
              <strong>{t("product.warning")}</strong>
              {about.warnings.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
      {hasQuestions ? (
        <section id="product-questions" aria-labelledby="product-questions-title">
          <h2 id="product-questions-title">{t("product.questions")}</h2>
          <div className="product-faq">
            {about.faq.map((item) => (
              <Disclosure key={item.q} summary={item.q}>
                <p className="m-0">{item.a}</p>
              </Disclosure>
            ))}
          </div>
        </section>
      ) : null}
      {children}
    </div>
  )
}
