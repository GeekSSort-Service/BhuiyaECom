// Size guides: one measurement table for a kind of product, shown on the website on every product of the ticked
// categories.

import { ArrowLeft, Check, Pencil, Plus, Ruler, X } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Loading, Nothing, PageHead, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { words } from "../lang"
import { addColumn, addRow, preset, removeColumn, removeRow, setCell, setColumn, stillNeeded, tidy, type Kind, type Table } from "../logic/sizeGuide"
import { Field, Problem, Sure, useAction, useLoad } from "../ui"

const t = words("categories")

/** The guide being typed; `id` null: a new one. */
type Editing = { id: string | null; request: string; table: Table; categories: string[] }

const KINDS: [Kind, string][] = [
  ["clothes", "Clothes"],
  ["rings", "Rings"],
  ["bangles", "Bangles"],
  ["empty", "Something else"],
]

export function SizeGuides() {
  const list = useLoad(() => get<Schemas["SizeGuides"]>("/admin/size-guides"), [])
  const [saved, setSaved] = useState<Schemas["SizeGuides"] | null>(null)
  const data = saved ?? list.data
  const [editing, setEditing] = useState<Editing | null>(null)
  const action = useAction()
  const categoryName = (id: string) => data?.categories.find((category) => category.id === id)?.name ?? ""

  const start = (kind: Kind) => {
    const table = preset(kind)
    setEditing({ id: null, request: newKey(), table: { ...table, title: table.title && t(table.title) }, categories: [] })
  }
  const edit = (guide: Schemas["SizeGuide"]) => setEditing({ id: guide.id, request: newKey(), table: { title: guide.title, columns: guide.columns, rows: guide.rows, note: guide.note }, categories: guide.category_ids })

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!editing || stillNeeded(editing.table) || action.busy) return
    void action.run(async () => {
      const body = { request_id: editing.request, ...tidy(editing.table), category_ids: editing.categories } satisfies Schemas["SizeGuideSave"]
      setSaved(await post<Schemas["SizeGuides"]>(editing.id ? `/admin/size-guides/${editing.id}` : "/admin/size-guides", body))
      setEditing(null)
      toast(t("Size guide saved"))
    })
  }
  const takeAway = (id: string) =>
    action.run(async () => {
      setSaved(await remove<Schemas["SizeGuides"]>(`/admin/size-guides/${id}`))
      toast(t("Size guide removed"))
    })

  return (
    <>
      <PageHead title={t("Size guides")} icon={Ruler} sub={t("A measurement table, shown on the website on every product of the categories you tick.")}>
        <a className="button quiet" href="#/categories">
          <ArrowLeft size={16} aria-hidden /> {t("Categories")}
        </a>
      </PageHead>
      <Problem text={list.error} />
      {!data && !list.error && <Loading />}

      {data && !editing && (
        <>
          <div className="card flex flex-wrap items-center gap-2">
            <strong className="mr-1">{t("New size guide for")}</strong>
            {KINDS.map(([kind, label]) => (
              <button key={kind} type="button" className="chip" onClick={() => start(kind)}>
                <Plus size={14} aria-hidden /> {t(label)}
              </button>
            ))}
          </div>
          {data.guides.length === 0 && <Nothing icon={Ruler} title={t("No size guide yet")} />}
          {data.guides.map((guide) => (
            <div key={guide.id} className="card">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="mr-auto">{guide.title}</strong>
                <button type="button" className="quiet" onClick={() => edit(guide)}>
                  <Pencil size={15} aria-hidden /> {t("Edit")}
                </button>
                <Sure label={<X size={15} aria-hidden />} name={t("Remove {name}", { name: guide.title })} ask={t("Tap again to remove")} disabled={action.busy} onYes={() => takeAway(guide.id)} />
              </div>
              <p className="soft">{guide.category_ids.length ? guide.category_ids.map(categoryName).join(", ") : t("Not shown anywhere: tick a category")}</p>
              <div className="overflow-x-auto">
                <table className="border-collapse text-left [&_td]:border-t [&_td]:border-(--bd) [&_td]:py-1.5 [&_td]:pr-8 [&_th]:py-1.5 [&_th]:pr-8">
                  <thead>
                    <tr>
                      {guide.columns.map((name, c) => (
                        <th key={c}>{name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {guide.rows.map((cells, r) => (
                      <tr key={r}>
                        {cells.map((cell, c) => (
                          <td key={c}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {guide.note && <p className="soft">{guide.note}</p>}
            </div>
          ))}
          <Problem text={action.error} />
        </>
      )}

      {data && editing && <Editor editing={editing} categories={data.categories} busy={action.busy} error={action.error} onChange={setEditing} onSave={save} onClose={() => (action.clear(), setEditing(null))} />}
    </>
  )
}

function Editor({ editing, categories, busy, error, onChange, onSave, onClose }: { editing: Editing; categories: Schemas["SizeGuideCategory"][]; busy: boolean; error: string; onChange: (editing: Editing) => void; onSave: (event: FormEvent) => void; onClose: () => void }) {
  const { table } = editing
  const to = (next: Table) => onChange({ ...editing, table: next })
  const needed = stillNeeded(table)
  const tick = (id: string, on: boolean) => onChange({ ...editing, categories: on ? [...editing.categories, id] : editing.categories.filter((other) => other !== id) })
  return (
    <form className="card" onSubmit={onSave}>
      <Field label={t("Name of this guide")}>
        <input maxLength={80} value={table.title} onChange={(e) => to({ ...table, title: e.target.value })} />
      </Field>
      <div className="overflow-x-auto">
        <table>
          <thead>
            <tr>
              {table.columns.map((name, c) => (
                <th key={c}>
                  <input aria-label={t("Heading of column {n}", { n: c + 1 })} className="min-w-[110px] font-semibold" maxLength={30} value={name} onChange={(e) => to(setColumn(table, c, e.target.value))} />
                  {table.columns.length > 2 && (
                    <button type="button" className="link" onClick={() => to(removeColumn(table, c))}>
                      {t("Remove column")}
                    </button>
                  )}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {table.rows.map((cells, r) => (
              <tr key={r}>
                {cells.map((cell, c) => (
                  <td key={c}>
                    <input aria-label={t("Row {row}, column {n}", { row: r + 1, n: c + 1 })} className="min-w-[110px]" maxLength={30} value={cell} onChange={(e) => to(setCell(table, r, c, e.target.value))} />
                  </td>
                ))}
                <td>
                  <button type="button" className="quiet" aria-label={t("Remove row {row}", { row: r + 1 })} disabled={table.rows.length <= 1} onClick={() => to(removeRow(table, r))}>
                    <X size={14} aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="my-2 flex flex-wrap gap-2">
        <button type="button" className="quiet" onClick={() => to(addRow(table))}>
          <Plus size={15} aria-hidden /> {t("Row")}
        </button>
        <button type="button" className="quiet" onClick={() => to(addColumn(table))}>
          <Plus size={15} aria-hidden /> {t("Column")}
        </button>
      </div>
      <Field label={t("Note under the table (optional): how to measure")}>
        <textarea rows={2} maxLength={500} value={table.note} onChange={(e) => to({ ...table, note: e.target.value })} />
      </Field>
      <strong>{t("Show on these categories")}</strong>
      <div className="my-2 flex flex-wrap gap-x-5 gap-y-2">
        {categories.map((category) => (
          <label key={category.id} className="flex items-center gap-2">
            <input type="checkbox" checked={editing.categories.includes(category.id)} onChange={(e) => tick(category.id, e.target.checked)} />
            {category.name}
          </label>
        ))}
        {categories.length === 0 && <span className="soft">{t("Add a category first.")}</span>}
      </div>
      <Problem text={error} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={!!needed || busy}>
          <Check size={16} aria-hidden /> {t("Save size guide")}
        </button>
        <button type="button" className="quiet" onClick={onClose}>
          {t("Cancel")}
        </button>
        {needed && <span className="soft">{t(needed)}</span>}
      </div>
    </form>
  )
}
