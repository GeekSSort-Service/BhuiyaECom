// Import products (spec/08 §2.13, spec/04 4.11): choose a Shopify products export, see what it would do row by row,
// then import it once. Nothing is added until Import is pressed.

import { AlertTriangle, CheckCircle2, FileUp, PackagePlus, PackageSearch, Upload, XCircle } from "lucide-react"
import { useState, type ChangeEvent } from "react"
import { get, post, sendCsv, type Schemas } from "../api"
import { Badge, Loading, Nothing, PageHead, StatTabs, toast } from "../components/ui/kit"
import { Switch } from "../components/ui/showing"
import { newKey } from "../logic/key"
import { takaShown } from "../logic/money"
import { Problem, useAction, useLoad } from "../ui"
import { num, when, words } from "../lang"

const t = words("import")
/** A moment for reading, in Dhaka time and the shop's language. */
const dhakaShown = (iso: string) => when(iso, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })

type Read = Schemas["ImportRead"]
type Row = Schemas["ImportRow"]

const STATE: Record<Row["state"], [string, "good" | "plain" | "bad"]> = {
  new: ["New", "good"],
  in_shop: ["In the shop: left as it is", "plain"],
  problem: ["Not imported", "bad"],
}

/** How many rows show before "Show all". */
const FIRST_ROWS = 50
/** How many products a check lists before "+ N more". */
const CHECK_ITEMS = 30

export function Import() {
  const [open, setOpen] = useState<Read | null>(null)
  const past = useLoad(() => get<Schemas["ImportList"]>("/admin/imports"), [open?.import.id, open?.import.status])
  const choose = useAction()

  const chosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    choose.run(async () => {
      const path = `/admin/imports?key=${newKey()}&file=${encodeURIComponent(file.name)}`
      setOpen(await sendCsv<Read>(path, file))
    })
  }
  const reopen = (id: string) => choose.run(async () => setOpen(await get<Read>(`/admin/imports/${id}`)))

  return (
    <>
      <PageHead title={t("Import products")} icon={FileUp} sub={t("Bring many products in at once from a Shopify products export. You see every row first; nothing is added until you press Import.")} />
      <Problem text={choose.error} />
      {!open && (
        <section className="card">
          <h2 className="m-0!">{t("Choose the products file")}</h2>
          <p className="soft mt-0.5! mb-4!">{t("In Shopify: Products → Export → “CSV for Excel, Numbers or other”. Up to 5,000 products and 20 MB.")}</p>
          <label className="quiet inline-flex! cursor-pointer items-center gap-2 rounded-[12px] border border-dashed border-(--bd2) px-4 py-3">
            <Upload size={17} aria-hidden /> {choose.busy ? t("Reading the file…") : t("Choose the .csv file")}
            <input type="file" accept=".csv,text/csv" className="sr-only" disabled={choose.busy} onChange={chosen} />
          </label>
        </section>
      )}
      {open && <Opened key={open.import.id + open.import.status} read={open} onRead={setOpen} onClose={() => setOpen(null)} />}
      {!open && <Past list={past.data?.imports} error={past.error} onOpen={reopen} />}
    </>
  )
}

function Opened({ read, onRead, onClose }: { read: Read; onRead: (read: Read) => void; onClose: () => void }) {
  const [publish, setPublish] = useState(false)
  const [all, setAll] = useState(false)
  const action = useAction()
  const s = read.import
  const done = s.status === "imported"
  const start = () =>
    action.run(async () => {
      const result = await post<Read>(`/admin/imports/${s.id}/start`, { publish } satisfies Schemas["ImportStart"])
      toast(t.count(result.import.created ?? 0, "{n} product added to the shop", "{n} products added to the shop"))
      onRead(result)
    })
  const rows = all ? read.rows : read.rows.slice(0, FIRST_ROWS)

  return (
    <>
      <section className="card flex flex-wrap items-center gap-3">
        <span className="mr-auto min-w-0">
          <strong className="block truncate">{s.file_name}</strong>
          <span className="soft">
            {t("Checked by {name}, {at}", { name: s.by, at: dhakaShown(s.created_at) })}
            {s.imported_at && ` · ${t("imported {at}", { at: dhakaShown(s.imported_at) })}`}
          </span>
        </span>
        <button type="button" className="quiet" onClick={onClose}>
          {done ? t("Import another file") : t("Choose another file")}
        </button>
      </section>

      {done ? (
        <StatTabs
          label={t("What the import did")}
          value={null}
          items={[
            { key: "created", label: t("Added"), count: s.created ?? 0, hint: s.published ? t("Priced ones are on the website") : t("Hidden: show them on Products"), icon: CheckCircle2, tone: "good" },
            { key: "skipped", label: t("Not added"), count: s.skipped ?? 0, hint: t("In the shop already, or a problem"), icon: XCircle, tone: (s.skipped ?? 0) > 0 ? "warn" : "plain" },
            { key: "total", label: t("In the file"), count: s.total, hint: t("Products read from the file"), icon: PackageSearch, tone: "plain" },
          ]}
        />
      ) : (
        <StatTabs
          label={t("What importing would do")}
          value={null}
          items={[
            { key: "new", label: t("To be added"), count: s.to_create, hint: t("New to the shop"), icon: PackagePlus, tone: "good" },
            { key: "in_shop", label: t("In the shop already"), count: s.in_shop, hint: t("Left as they are"), icon: PackageSearch, tone: "plain" },
            { key: "problem", label: t("Not imported"), count: s.problems, hint: t("Something in the row is wrong"), icon: AlertTriangle, tone: s.problems > 0 ? "warn" : "plain" },
          ]}
        />
      )}

      {!done && (
        <section className="card">
          <div className="flex flex-wrap items-center gap-3">
            <Switch on={publish} label={t("Show priced products on the website straight away")} onChange={setPublish} />
            <span className="mr-auto">
              <strong className="block">{t("Show priced products on the website straight away")}</strong>
              <span className="soft">{t("Off: they come in hidden, so you can add photos first. Products without a price always come in hidden.")}</span>
            </span>
            <button type="button" disabled={action.busy || s.to_create === 0} onClick={start}>
              {action.busy ? t("Importing…") : t.count(s.to_create, "Import {n} product", "Import {n} products")}
            </button>
          </div>
          <Problem text={action.error} />
          <p className="soft mb-0! mt-3!">
            {t("Pictures in the file are on another website: they are kept with the product to fetch later and are not shown. Add the shop's own photos on each product page.")}
          </p>
        </section>
      )}

      {done && read.failed.length > 0 && (
        <section className="card">
          <h2 className="m-0!">{t("Not added")}</h2>
          <ul className="mb-0!">
            {read.failed.map((f, i) => (
              <li key={i}>
                <strong>{f.title}</strong>: {f.reason}
              </li>
            ))}
          </ul>
        </section>
      )}
      {done && read.added.length > 0 && (
        <section className="card">
          <h2 className="m-0!">{t("Added")}</h2>
          <p className="soft mt-0.5! mb-2!">{t("The first {n}. Open one to add photos and page details.", { n: read.added.length })}</p>
          <div className="flex flex-wrap gap-2">
            {read.added.map((p) => (
              <a key={p.id} href={`#/products/${p.id}`}>
                <Badge>{p.title}</Badge>
              </a>
            ))}
          </div>
          <p className="mb-0! mt-3!">
            <a href="#/products">{t("See all products →")}</a>
          </p>
        </section>
      )}

      {!done && read.categories.length > 0 && (
        <section className="card">
          <h2 className="m-0!">{t("Where the new products go")}</h2>
          <p className="soft mt-0.5! mb-2!">{t("Matched by name to your categories. To change one, make or rename a category, then check the file again.")}</p>
          <div className="flex flex-wrap gap-2">
            {read.categories.map((c) => (
              <Badge key={c.name} tone={c.name === "No category" ? "warn" : "plain"}>
                {c.name === "No category" ? t("No category") : c.name}: {num(c.count)}
              </Badge>
            ))}
          </div>
        </section>
      )}

      {!done && read.checks.length > 0 && (
        <section className="card">
          <h2 className="m-0!">{t("Worth a look")}</h2>
          {read.checks.map((check) => (
            <details key={check.key} className="mt-2">
              <summary className="cursor-pointer">
                <Badge tone={check.level === "warn" ? "warn" : "plain"}>{num(check.items.length)}</Badge> {check.title}
              </summary>
              <ul className="soft mb-0!">
                {check.items.slice(0, CHECK_ITEMS).map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
                {check.items.length > CHECK_ITEMS && <li>{t("+ {n} more", { n: check.items.length - CHECK_ITEMS })}</li>}
              </ul>
            </details>
          ))}
        </section>
      )}

      <section className="card table-card">
        <div className="thead import-grid">
          <span>{t("Product")}</span>
          <span>{t("What happens")}</span>
          <span>{t("Category")}</span>
          <span className="num">{t("Price")}</span>
          <span>{t("Notes")}</span>
        </div>
        {rows.map((row, i) => (
          <div key={`${row.handle}-${i}`} className="trow import-grid">
            <span className="min-w-0">
              <strong className="block truncate">{row.title}</strong>
              <span className="soft block truncate">
                /{row.handle}
                {row.sku && ` · ${row.sku}`}
                {row.variant !== "Default" && ` · ${row.variant}`}
              </span>
            </span>
            <span>
              <Badge tone={STATE[row.state][1]}>{t(STATE[row.state][0])}</Badge>
            </span>
            <span className="only-wide">{row.category ?? <span className="soft">{t("None")}</span>}</span>
            <span className="num">{row.price_paisa > 0 ? takaShown(row.price_paisa) : <span className="soft">{t("No price")}</span>}</span>
            <span className="import-notes soft">
              {[row.category && t("In {category}", { category: row.category }), ...row.notes, row.pictures.length > 0 && t.count(row.pictures.length, "{n} picture to fetch later", "{n} pictures to fetch later")].filter(Boolean).join(" · ")}
            </span>
          </div>
        ))}
        {read.rows.length > FIRST_ROWS && (
          <div className="trow">
            <button type="button" className="quiet" onClick={() => setAll(!all)}>
              {all ? t("Show fewer") : t("Show all {n}", { n: read.rows.length })}
            </button>
          </div>
        )}
      </section>
    </>
  )
}

function Past({ list, error, onOpen }: { list: Schemas["ImportSummary"][] | undefined; error: string; onOpen: (id: string) => void }) {
  if (error) return <Problem text={error} />
  if (!list) return <Loading rows={2} />
  if (list.length === 0) return <Nothing icon={FileUp} title={t("No files yet")}>{t("Files you check and import are listed here.")}</Nothing>
  return (
    <section className="card table-card">
      <div className="thead import-past-grid">
        <span>{t("File")}</span>
        <span>{t("Checked")}</span>
        <span>{t("Result")}</span>
      </div>
      {list.map((s) => (
        <button key={s.id} type="button" className="trow import-past-grid ui-reset w-full! rounded-none! border-x-0! border-b-0! bg-transparent! text-left!" onClick={() => onOpen(s.id)}>
          <span className="min-w-0">
            <strong className="block truncate">{s.file_name}</strong>
            <span className="soft">{t.count(s.total, "{n} product in the file", "{n} products in the file")}</span>
          </span>
          <span className="only-wide soft">
            {s.by}, {dhakaShown(s.created_at)}
          </span>
          <span>{s.status === "imported" ? <Badge tone="good">{t("{n} added", { n: s.created ?? 0 })}</Badge> : <Badge tone="warn">{t("Checked, not imported")}</Badge>}</span>
        </button>
      ))}
    </section>
  )
}
