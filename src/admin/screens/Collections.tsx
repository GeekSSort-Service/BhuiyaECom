// Collections: the owner's hand-picked lists of products ("School lunch"). The website shows the active ones, and puts
// those marked for the menu in its top row. A product can be in several; nothing about the product changes.

import { Layers, Pencil, Plus, Trash2, X } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Badge, Drawer, Loading, Nothing, PageHead, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { words as wordsFor } from "../lang"

const t = wordsFor("collections")

type Collection = Schemas["Collection"]
type Chosen = Schemas["CollectionProduct"]

export function Collections() {
  const { data, error, again } = useLoad(() => get<Schemas["CollectionList"]>("/admin/collections"), [])
  const [editing, setEditing] = useState<Collection | "new" | null>(null)
  const all = data?.collections ?? []

  return (
    <>
      <PageHead title={t("Collections")} icon={Layers} sub={t("Hand-picked lists of products. The website shows the active ones, and puts those marked for the menu in its top row.")}>
        <button type="button" onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden /> {t("New collection")}
        </button>
      </PageHead>

      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && all.length === 0 && (
        <Nothing icon={Layers} title={t("No collections yet")}>
          {t("Press New collection and pick its products.")}
        </Nothing>
      )}
      {all.length > 0 && (
        <div className="card table-card">
          {all.map((collection) => (
            <Row key={collection.id} collection={collection} onEdit={() => setEditing(collection)} onChanged={again} />
          ))}
        </div>
      )}

      {editing && (
        <Editor
          key={editing === "new" ? "new" : editing.id}
          collection={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null)
            again()
          }}
        />
      )}
    </>
  )
}

function Row({ collection, onEdit, onChanged }: { collection: Collection; onEdit: () => void; onChanged: () => void }) {
  const action = useAction()
  const drop = () =>
    action.run(async () => {
      await remove(`/admin/collections/${collection.id}`)
      toast(t("{name} deleted.", { name: collection.title }))
      onChanged()
    })
  return (
    <div className="trow collections-grid" data-collection={collection.title}>
      <span className="min-w-0">
        {/* ui-reset styles the buttons inside it, so the title reads as text and not as a filled button */}
        <span className="ui-reset block font-semibold">
          <button type="button" className="max-w-full truncate text-left" onClick={onEdit}>
            {collection.title}
          </button>
        </span>
        <span className="block truncate text-[13px] text-(--tx3)">
          /collections/{collection.handle} · {t.count(collection.product_count, "{n} product", "{n} products")}
        </span>
        {action.error && <span className="block text-[13px] text-(--bad)">{action.error}</span>}
      </span>
      <span className="flex flex-wrap justify-end gap-1">
        {!collection.active && <Badge>{t("Off")}</Badge>}
        {collection.active && <Badge tone="good">{collection.in_menu ? t("In the menu") : t("On")}</Badge>}
      </span>
      <span className="flex justify-end gap-1">
        <button type="button" className="quiet px-2.5!" aria-label={t("Change {name}", { name: collection.title })} onClick={onEdit}>
          <Pencil size={15} aria-hidden />
        </button>
        <Sure label={<Trash2 size={15} aria-hidden />} name={t("Delete {name}", { name: collection.title })} ask={t("Delete?")} disabled={action.busy} onYes={drop} />
      </span>
    </div>
  )
}

function Editor({ collection, onClose, onDone }: { collection: Collection | null; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(collection?.title ?? "")
  const [handle, setHandle] = useState(collection?.handle ?? "")
  const [description, setDescription] = useState(collection?.description ?? "")
  const [position, setPosition] = useState(collection ? String(collection.position) : "")
  const [inMenu, setInMenu] = useState(collection?.in_menu ?? true)
  const [active, setActive] = useState(collection?.active ?? true)
  const [products, setProducts] = useState<Chosen[]>(collection?.products ?? [])
  // the same key until it is saved: pressing again after a lost connection does not make it twice
  const [key] = useState(newKey)
  const action = useAction(["title", "handle", "description", "position"])

  const save = (event: FormEvent) => {
    event.preventDefault()
    const fields = {
      title: title.trim(),
      description: description.trim(),
      in_menu: inMenu,
      active,
      product_ids: products.map((p) => p.id),
      // empty: the server makes the address from the name, and puts a new one after the others
      ...(handle.trim() ? { handle: handle.trim() } : {}),
      ...(position.trim() ? { position: Number(position) } : {}),
    }
    action.run(async () => {
      const done = collection
        ? (await post<Schemas["CollectionOne"]>(`/admin/collections/${collection.id}`, fields satisfies Schemas["CollectionChange"])).collection
        : (await post<Schemas["CollectionAdded"]>("/admin/collections", { ...fields, key } satisfies Schemas["NewCollection"])).collection
      toast(t("{name} saved.", { name: done.title }))
      onDone()
    })
  }

  const drop = () =>
    action.run(async () => {
      if (!collection) return
      await remove(`/admin/collections/${collection.id}`)
      toast(t("{name} deleted.", { name: collection.title }))
      onDone()
    })

  return (
    <Drawer title={collection ? collection.title : t("New collection")} onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <label className="field mb-0!">
          <span>{t("Name")}</span>
          <input value={title} required minLength={2} maxLength={60} placeholder={t("School lunch")} onChange={(e) => setTitle(e.target.value)} {...action.box("title")} />
          <FieldError of={action} name="title" />
        </label>
        <label className="field mb-0!">
          <span>{t("Web address (empty: made from the name)")}</span>
          <input value={handle} maxLength={100} placeholder="school-lunch" pattern="[a-z0-9]+(-[a-z0-9]+)*" onChange={(e) => setHandle(e.target.value)} {...action.box("handle")} />
          <FieldError of={action} name="handle" />
        </label>
        <label className="field mb-0!">
          <span>{t("Description (optional)")}</span>
          <textarea rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} {...action.box("description")} />
          <FieldError of={action} name="description" />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className="field mb-0! w-[150px]">
            <span>{t("Position (smaller first)")}</span>
            <input type="number" min={0} max={9999} value={position} onChange={(e) => setPosition(e.target.value)} {...action.box("position")} />
            <FieldError of={action} name="position" />
          </label>
          <label className="check mb-2">
            <input type="checkbox" checked={inMenu} onChange={(e) => setInMenu(e.target.checked)} /> {t("In the top menu")}
          </label>
          <label className="check mb-2">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> {t("Active (on the website)")}
          </label>
        </div>

        <h3 className="m-0! mt-1!">{t("Products in this collection")}</h3>
        {products.length > 0 && (
          <div className="card table-card m-0!">
            {products.map((product) => (
              <div key={product.id} className="trow collection-part-grid">
                {product.thumbnail ? <img src={product.thumbnail} alt="" className="h-10 w-10 rounded-[10px] object-cover" /> : <span className="h-10 w-10 rounded-[10px] bg-(--hv)" />}
                <span className="min-w-0">
                  <strong className="block truncate">{product.title}</strong>
                  {!product.published && <span className="block text-[13px] text-(--warn)">{t("Draft: not shown on the website")}</span>}
                </span>
                <button type="button" className="quiet px-2.5!" aria-label={t("Take {name} out", { name: product.title })} onClick={() => setProducts(products.filter((p) => p.id !== product.id))}>
                  <X size={15} aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
        <Finder chosen={products} onAdd={(one) => setProducts([...products, one])} />

        <Problem text={action.error} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={title.trim().length < 2 || action.busy}>
            {collection ? t("Save changes") : t("Save collection")}
          </button>
          <button type="button" className="quiet" onClick={onClose}>
            {t("Cancel")}
          </button>
          {collection && (
            <span className="ml-auto">
              <Sure label={t("Delete collection")} ask={t("Delete this collection?")} disabled={action.busy} onYes={drop} />
            </span>
          )}
        </div>
      </form>
    </Drawer>
  )
}

/** Find a product by name and add it. */
function Finder({ chosen, onAdd }: { chosen: Chosen[]; onAdd: (one: Chosen) => void }) {
  const [typed, setTyped] = useState("")
  const [found, setFound] = useState<Chosen[]>([])
  useEffect(() => {
    const words = typed.trim()
    if (words.length < 2) return setFound([])
    let current = true
    const timer = setTimeout(async () => {
      try {
        const data = await get<Schemas["ProductList"]>(`/admin/products?limit=8&q=${encodeURIComponent(words)}`)
        if (current) setFound(data.products.map((p) => ({ id: p.id, title: p.title, thumbnail: p.images[0]?.url ?? null, published: p.status === "published" })))
      } catch {
        if (current) setFound([])
      }
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [typed])
  return (
    <div className="relative">
      <input type="search" aria-label={t("Search products to add")} placeholder={t("Search products to add")} value={typed} onChange={(e) => setTyped(e.target.value)} />
      {found.length > 0 && (
        <ul className="buy-found" aria-label={t("Products found")}>
          {found.map((one) => {
            const already = chosen.some((c) => c.id === one.id)
            return (
              <li key={one.id}>
                <button
                  type="button"
                  className="ui-reset"
                  disabled={already}
                  onClick={() => {
                    onAdd(one)
                    setTyped("")
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{one.title}</span>
                  {already && <span className="text-(--tx2)">{t("in the collection")}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
