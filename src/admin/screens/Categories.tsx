import { useState, type FormEvent } from "react"
import { ArrowDown, ArrowUp, Check, Ellipsis, Eye, EyeOff, FolderTree, ImageIcon, Pencil, Plus, Trash2, X, Ruler } from "lucide-react"
import { cn } from "../lib/utils"
import { get, post, remove, type Schemas } from "../api"
import { Drawer, Loading, PageHead, Search, toast } from "../components/ui/kit"
import { PicturePicker, type Picture } from "../components/ui/showing"
import { FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { words } from "../lang"

const t = words("categories")

type Category = Schemas["Category"]

export function Categories() {
  const { data, error, again } = useLoad(() => get<Schemas["CategoryList"]>("/admin/categories"), [])
  const [pictures, setPictures] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [choosing, setChoosing] = useState<Category | null>(null)
  const [more, setMore] = useState<string | null>(null)
  const action = useAction()
  // the server answers in the website's order: lower place first, then by name
  const all = data?.categories ?? []
  const tops = all.filter((c) => !c.parent_id)
  const childrenOf = (id: string) => all.filter((c) => c.parent_id === id)

  const move = (category: Category, direction: Schemas["CategoryDirection"]) =>
    action.run(async () => {
      await post(`/admin/categories/${category.id}/move`, { direction } satisfies Schemas["CategoryMove"])
      again()
    })
  const drop = (category: Category) =>
    action.run(async () => {
      await remove<Schemas["CategoryDeleted"]>(`/admin/categories/${category.id}`)
      toast(t("{name} deleted", { name: category.name }))
      again()
    })

  const row = (category: Category, siblings: Category[]) => {
    const at = siblings.findIndex((c) => c.id === category.id)
    const top = !category.parent_id
    const children = top ? childrenOf(category.id) : []
    return (
      <div key={category.id}>
        <div className={top ? "category-row" : "category-row category-sub"}>
          {top && (category.image ? <img className="thumb" src={category.image.url} alt="" /> : <span className="thumb grid place-items-center bg-(--hv) text-(--tx3)"><ImageIcon size={16} aria-hidden /></span>)}
          {renaming === category.id ? (
            <NameBox
              label={t("New name for {name}", { name: category.name })}
              start={category.name}
              onCancel={() => setRenaming(null)}
              onSave={async (name) => {
                await post(`/admin/categories/${category.id}`, { name } satisfies Schemas["CategoryChange"])
                setRenaming(null)
                again()
              }}
            />
          ) : (
            <button type="button" className="category-name mr-auto min-w-0" title={t("Rename")} aria-label={t("Rename {name}", { name: category.name })} onClick={() => setRenaming(category.id)}>
              <strong className={cn(!top && "font-medium", !category.active && "soft")}>{category.name}</strong>
              {!category.active && <span className="soft"> {t("(hidden)")}</span>}
              <Pencil size={13} aria-hidden className="text-(--tx3)" />
            </button>
          )}
          <button type="button" className="quiet" onClick={() => setChoosing(category)} title={t("Choose its products")}>
            {t.count(category.products, "{n} product", "{n} products")}
          </button>
          {top && (
            <button type="button" className="quiet" aria-expanded={adding === category.id} onClick={() => setAdding(adding === category.id ? null : category.id)}>
              <Plus size={15} aria-hidden /> {t("Subcategory")}
            </button>
          )}
          <button type="button" className="quiet" aria-expanded={more === category.id} aria-label={t("More for {name}", { name: category.name })} title={t("More")} onClick={() => setMore(more === category.id ? null : category.id)}>
            <Ellipsis size={16} aria-hidden />
          </button>
        </div>
        {more === category.id && (
          <div className={cn("category-more", !top && "category-sub")}>
            <button type="button" className="quiet" disabled={action.busy || at <= 0} onClick={() => move(category, "up")}>
              <ArrowUp size={15} aria-hidden /> {t("Move up")}
            </button>
            <button type="button" className="quiet" disabled={action.busy || at < 0 || at >= siblings.length - 1} onClick={() => move(category, "down")}>
              <ArrowDown size={15} aria-hidden /> {t("Move down")}
            </button>
            {top && (
              <button type="button" className="quiet" aria-expanded={pictures === category.id} onClick={() => setPictures(pictures === category.id ? null : category.id)}>
                <ImageIcon size={15} aria-hidden /> {t("Pictures")}
              </button>
            )}
            <button
              type="button"
              className="quiet"
              disabled={action.busy}
              onClick={() => action.run(async () => (await post(`/admin/categories/${category.id}`, { active: !category.active } satisfies Schemas["CategoryChange"]), again()))}
            >
              {category.active ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />} {category.active ? t("Hide from the website") : t("Show on the website")}
            </button>
            <Sure
              label={
                <>
                  <Trash2 size={15} aria-hidden /> {t("Delete")}
                </>
              }
              ask={children.length ? t("Delete its subcategories first") : t("Delete? Its products stay in the shop")}
              disabled={action.busy || children.length > 0}
              onYes={() => drop(category)}
            />
          </div>
        )}
        {pictures === category.id && <CategoryPictures category={category} onSaved={again} />}
        {children.map((child) => row(child, children))}
        {adding === category.id && (
          <div className="category-row category-sub">
            <NameBox
              label={t("Name of the new subcategory of {name}", { name: category.name })}
              start=""
              saveWords={t("Add subcategory")}
              onCancel={() => setAdding(null)}
              onSave={async (name) => {
                await post("/admin/categories", { name, parent_id: category.id } satisfies Schemas["NewCategory"])
                toast(t("{name} added inside {parent}", { name, parent: category.name }))
                again()
              }}
              keepOpen
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <PageHead title={t("Categories")} icon={FolderTree} sub={t("Group products so shoppers find them. The website lists them in this order; use the arrows to move one. Hide one to take it off the website.")}>
        <a className="button quiet" href="#/categories/size-guides">
          <Ruler size={16} aria-hidden /> {t("Size guides")}
        </a>
      </PageHead>
      <Problem text={error || action.error} />
      <div className="card">
        <h2>{t("Add a category")}</h2>
        <div className="category-row">
          <NameBox
            label={t("Name of the new category")}
            start=""
            saveWords={t("Add category")}
            onSave={async (name) => {
              await post("/admin/categories", { name, parent_id: null } satisfies Schemas["NewCategory"])
              toast(t("{name} added", { name }))
              again()
            }}
            keepOpen
          />
        </div>
        <p className="soft mb-0!">{t("A new category goes to the end of its list. To put one inside another, press + Subcategory on that category.")}</p>
      </div>
      {!data && !error && <Loading rows={4} />}
      {tops.map((top) => (
        <div key={top.id} className="card">
          {row(top, tops)}
        </div>
      ))}
      {choosing && <ProductsOf category={choosing} onClose={() => setChoosing(null)} onSaved={again} />}
    </>
  )
}

/** A name typed in place: Enter saves, Escape stops. `keepOpen` empties it after saving, for the next one. */
function NameBox({ label, start, saveWords, onSave, onCancel, keepOpen }: { label: string; start: string; saveWords?: string; onSave: (name: string) => Promise<void>; onCancel?: () => void; keepOpen?: boolean }) {
  const [name, setName] = useState(start)
  const action = useAction(["name", "parent_id"])
  const save = (event: FormEvent) => {
    event.preventDefault()
    const typed = name.trim()
    if (!typed) return
    action.run(async () => {
      await onSave(typed)
      if (keepOpen) setName("")
    })
  }
  return (
    <form onSubmit={save} className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
      <span className="min-w-[200px] flex-1">
        <input
          autoFocus={!!onCancel}
          required
          maxLength={100}
          aria-label={label}
          placeholder={label}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
          {...action.box("name")}
        />
        <FieldError of={action} name="name" />
        <FieldError of={action} name="parent_id" />
        {action.error && !action.problemAt("name") && !action.problemAt("parent_id") &&<span className="block text-[12.5px] text-(--bad)">{action.error}</span>}
      </span>
      <button type="submit" disabled={action.busy}>
        {saveWords ?? <Check size={15} aria-hidden />}
        {!saveWords && <span className="sr-only">{t("Save")}</span>}
      </button>
      {onCancel && (
        <button type="button" className="quiet" onClick={onCancel} aria-label={t("Stop")}>
          <X size={15} aria-hidden />
        </button>
      )}
    </form>
  )
}

/** Tick the products that belong in a category; saved together. */
function ProductsOf({ category, onClose, onSaved }: { category: Category; onClose: () => void; onSaved: () => void }) {
  const [words, setWords] = useState("")
  const list = useLoad(() => get<Schemas["ProductList"]>(`/admin/products?limit=200${words ? `&q=${encodeURIComponent(words)}` : ""}`), [words])
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  const action = useAction()
  const inIt = (p: Schemas["Product"]) => ticked[p.id] ?? p.categories.some((c) => c.id === category.id)
  const changed = Object.keys(ticked).length
  const save = () =>
    action.run(async () => {
      const add = Object.entries(ticked).filter(([, on]) => on).map(([id]) => id)
      const out = Object.entries(ticked).filter(([, on]) => !on).map(([id]) => id)
      const done = await post<Schemas["CategoryProductCount"]>(`/admin/categories/${category.id}/products`, { add, remove: out } satisfies Schemas["CategoryProductsChange"])
      toast(t.count(done.products, "{name} has {n} product now", "{name} has {n} products now", { name: category.name }))
      onSaved()
      onClose()
    })
  return (
    <Drawer title={t("Products in {name}", { name: category.name })} sub={t("Tick the products that belong here. A product can be in more than one category.")} onClose={onClose}>
      <Search label={t("Find a product")} focus onSearch={setWords} />
      <Problem text={list.error || action.error} />
      {!list.data && !list.error && <Loading rows={5} />}
      <div className="mt-2 grid gap-1">
        {list.data?.products.map((p) => (
          <label key={p.id} className="check">
            <input type="checkbox" checked={inIt(p)} onChange={(e) => setTicked({ ...ticked, [p.id]: e.target.checked })} />
            <span className="min-w-0">
              {p.title}
              {p.status !== "published" && <span className="soft"> · {t("draft")}</span>}
            </span>
          </label>
        ))}
        {list.data && list.data.products.length === 0 && <p className="soft">{t("No product matches that.")}</p>}
        {list.data && list.data.count > list.data.products.length && <p className="soft">{t("Showing the first 200: search to find others.")}</p>}
      </div>
      <div className="mt-4 flex gap-2">
        <button type="button" disabled={action.busy || changed === 0} onClick={save}>
          {t.count(changed, "Save {n} change", "Save {n} changes")}
        </button>
        <button type="button" className="quiet" onClick={onClose}>
          {t("Close")}
        </button>
      </div>
    </Drawer>
  )
}

/** The two pictures of a top category (spec/08 §4.8): saved as soon as one is chosen or removed. */
function CategoryPictures({ category, onSaved }: { category: Category; onSaved: () => void }) {
  const action = useAction()
  const save = (key: "image" | "hero_image", picture: Picture | null) =>
    action.run(async () => {
      await post(`/admin/categories/${category.id}`, { [key]: picture?.path ?? null } satisfies Schemas["CategoryChange"])
      toast(picture ? t("Picture saved — the website shows it within a minute") : t("Picture removed"))
      onSaved()
    })
  return (
    <div className="grid gap-4 py-3 sm:grid-cols-2">
      <PicturePicker label={t("Picture on the home page")} hint={t("About 380 wide and 340 tall.")} picture={category.image ?? null} ratio={380 / 340} onChange={(p) => save("image", p)} onError={action.setError} />
      <PicturePicker label={t("Picture in the big home banner")} hint={t("About 1040 wide and 1008 tall.")} picture={category.hero_image ?? null} ratio={1040 / 1008} onChange={(p) => save("hero_image", p)} onError={action.setError} />
      <Problem text={action.error} />
    </div>
  )
}
