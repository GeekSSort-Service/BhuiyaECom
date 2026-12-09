import { useState, type FormEvent } from "react"
import { Package, Plus } from "lucide-react"
import { get, type Schemas } from "../api"
import { Badge, Key, PageHead, Segmented, useKey } from "../components/ui/kit"
import { takaShown } from "../logic/money"
import { Problem, useLoad } from "../ui"
import { cn } from "../lib/utils"
import { num, when, words } from "../lang"

const t = words("products")

const PAGE = 20

type Showing = "" | "published" | "draft"
const SHOWING: readonly (readonly [Showing, string])[] = [
  ["", "All"],
  ["published", "On the website"],
  ["draft", "Drafts"],
]

type Product = Schemas["Product"]
const day = (at: string) => when(at, { day: "numeric", month: "short" })

/** The cheapest variant: its price is the "from" price, and its cost gives the margin. */
const cheapest = (product: Product) => product.variants.reduce((low, v) => (low && low.price_paisa <= v.price_paisa ? low : v), product.variants[0])

function ProductRow({ product }: { product: Product }) {
  const low = cheapest(product)
  const several = new Set(product.variants.map((v) => v.price_paisa)).size > 1
  const counted = product.variants.filter((v) => v.counted)
  const free = counted.reduce((n, v) => n + v.on_hand - v.reserved, 0)
  const margin = low && low.cost_paisa != null && low.price_paisa > 0 ? Math.round(((low.price_paisa - low.cost_paisa) * 100) / low.price_paisa) : null
  const sku = product.variants.length > 1 ? t("{n} sizes or kinds", { n: product.variants.length }) : low?.sku ? t("Code {sku}", { sku: low.sku }) : ""
  return (
    <a className="trow products-grid" href={`#/products/${product.id}`} data-product={product.id}>
      {product.images[0] ? <img className="thumb" src={product.images[0].url} alt="" /> : <span className="thumb nophoto">{t("No photo")}</span>}
      <span className="min-w-0">
        <strong className="block truncate">{product.title}</strong>
        <span className={cn("block truncate text-[13px] text-(--tx3)", !sku && "max-lg:block lg:hidden")}>
          {sku && <span className="only-wide">{sku}</span>}
          <span className="only-narrow">
            {low ? takaShown(low.price_paisa) : t("No price")}
            {counted.length > 0 && ` · ${t("{n} in stock", { n: free })}`}
          </span>
        </span>
      </span>
      <span className="only-wide truncate text-(--tx2)">{product.categories.map((c) => c.name).join(", ") || "—"}</span>
      <span className="only-wide num">
        {low && low.compare_at_paisa != null && low.compare_at_paisa > low.price_paisa && <s className="mr-1.5 text-[12px] text-(--tx3)">{takaShown(low.compare_at_paisa)}</s>}
        <strong>
          {several && low ? t("from {price}", { price: takaShown(low.price_paisa) }) : low ? takaShown(low.price_paisa) : "—"}
        </strong>
      </span>
      <span className={cn("only-wide num", margin !== null && margin < 15 && "text-(--warn)")} title={margin === null ? t("No cost entered") : t("Price less cost, of the price")}>
        {margin === null ? "—" : `${num(margin)}%`}
      </span>
      <span className="only-wide num">{counted.length === 0 ? <span className="text-(--tx3)">{t("not counted")}</span> : free <= 0 ? <Badge tone="bad">{t("out")}</Badge> : num(free)}</span>
      <span>
        <Badge tone={product.status === "published" ? "good" : "warn"}>{product.status === "published" ? t("On website") : t("Draft")}</Badge>
      </span>
      <span className="only-wide num text-(--tx3)">{day(product.updated_at)}</span>
    </a>
  )
}

export function Products() {
  const [typed, setTyped] = useState("")
  useKey("F2", () => (location.hash = "#/products/new"))
  const [search, setSearch] = useState("")
  const [offset, setOffset] = useState(0)
  const [showing, setShowing] = useState<Showing>("")
  const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
  if (search) query.set("q", search)
  if (showing) query.set("status", showing)
  const { data, error } = useLoad(() => get<Schemas["ProductList"]>(`/admin/products?${query}`), [search, offset, showing])

  const find = (event: FormEvent) => {
    event.preventDefault()
    setOffset(0)
    setSearch(typed.trim())
  }

  return (
    <>
      <PageHead title={t("Products")} icon={Package} sub={t("What you sell: photos, price and whether the website shows it.")}>
        <a className="button" href="#/products/new">
          <Plus size={16} aria-hidden /> {t("Add product")} <Key>F2</Key>
        </a>
      </PageHead>
      <Segmented
        label={t("Which products")}
        value={showing}
        onChange={(next) => (setOffset(0), setShowing(next))}
        options={SHOWING.map(([key, label]) => [key, t(label)] as const)}
      />
      <form className="row" onSubmit={find}>
        <input aria-label={t("Name, code or barcode")} placeholder={t("Name, code or barcode")} value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button type="submit" className="quiet">
          {t("Find")}
        </button>
      </form>
      <Problem text={error} />
      {data && data.products.length === 0 && <p>{search || showing ? t("No product matches.") : t("No products yet.")}</p>}
      {!!data?.products.length && (
        <div className="card table-card enter">
          <div className="thead products-grid" aria-hidden>
            <span />
            <span>{t("Product")}</span>
            <span>{t("Category")}</span>
            <span className="num">{t("Price")}</span>
            <span className="num">{t("Margin")}</span>
            <span className="num">{t("In stock")}</span>
            <span>{t("Status")}</span>
            <span className="num">{t("Changed")}</span>
          </div>
          {data.products.map((product) => (
            <ProductRow key={product.id} product={product} />
          ))}
        </div>
      )}
      {data && data.count > PAGE && (
        <div className="row">
          <button type="button" className="quiet" disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>
            {t("Previous")}
          </button>
          <button type="button" className="quiet" disabled={offset + PAGE >= data.count} onClick={() => setOffset(offset + PAGE)}>
            {t("Next")}
          </button>
        </div>
      )}
    </>
  )
}
