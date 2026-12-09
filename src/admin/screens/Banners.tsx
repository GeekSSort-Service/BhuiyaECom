// Banners (spec/08 §2.16): pictures at chosen places of the website and the phone app, and coloured words in the menu.
// The form asks three things: where, which picture, and where a tap goes. Dates and a phone picture are optional.

import { CalendarClock, Image as ImageIcon, Pencil, Plus, Radio, TriangleAlert, ZapOff } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Drawer, Loading, Nothing, PageHead, StatTabs, toast, useKey } from "../components/ui/kit"
import { DateFields, PicturePicker, StateBadge, Switch, datesLine, datesOk, groupOf, type Group, type Picture } from "../components/ui/showing"
import { dhakaMinute, fromDhakaMinute } from "../logic/day"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { digits, words } from "../lang"
import { ELSEWHERE, PAGE, PLACES, isGone, placeName, spotOf, type Place } from "../logic/places"
import { Field, FieldError, Problem, Sure, useAction, useLoad } from "../ui"

type Banner = Schemas["Banner"]

const t = words("website")

/** The place's name, in the screen's language. */
const placeSaid = (place: string) => t(placeName(place))

/** "Up to 4", or a bare figure ("1", "–") with the language's digits. */
const countSaid = (count: string) => (/^[\d–]+$/.test(count) ? digits(count) : t(count))

/** The hint under the picture: "wide", "tall" or "square", and the size that fits. */
function pictureHint(place: Place) {
  const size = PLACES[place].size
  if (!size) return ""
  const [w, h] = size
  if (w > h * 1.5) return t("A wide picture works best: make it about {w} wide and {h} tall.", { w, h })
  if (h > w * 1.5) return t("A tall picture works best: make it about {w} wide and {h} tall.", { w, h })
  return t("A square picture works best: make it about {w} wide and {h} tall.", { w, h })
}

export function Banners() {
  const { data, error, again } = useLoad(() => get<Schemas["Banners"]>("/admin/banners"), [])
  const [only, setOnly] = useState<Group | null>(null)
  const [editing, setEditing] = useState<Banner | "new" | null>(null)
  useKey("n", () => setEditing("new"))
  const all = data?.banners ?? []
  const count = (group: Group) => all.filter((b) => groupOf(b.state) === group).length
  const shown = only ? all.filter((b) => groupOf(b.state) === only) : all

  const switchOver = async (banner: Banner, active: boolean) => {
    try {
      await post(`/admin/banners/${banner.id}`, { active } satisfies Schemas["BannerChange"])
      toast(active ? t("{name}: showing in the shop", { name: banner.title }) : t("{name}: hidden", { name: banner.title }))
      again()
    } catch (problem) {
      toast((problem as Error).message, true)
    }
  }

  return (
    <>
      <PageHead title={t("Banners")} icon={ImageIcon} sub={t("Pictures for the shop's home page and the phone app, and coloured words in the menu. Changes show within a minute.")}>
        <button type="button" onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden /> {t("Add banner")}
        </button>
      </PageHead>
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && (
        <>
          <StatTabs
            label={t("Banners by state")}
            value={only}
            onChange={(key) => setOnly(only === key ? null : key)}
            items={[
              { key: "live", label: t("Live"), count: count("live"), hint: t("showing now"), icon: Radio, tone: "good" },
              { key: "scheduled", label: t("Scheduled"), count: count("scheduled"), hint: t("start later"), icon: CalendarClock, tone: "warn" },
              { key: "off", label: t("Off or ended"), count: count("off"), hint: t("not showing"), icon: ZapOff, tone: "plain" },
            ]}
          />
          {all.length === 0 && (
            <Nothing icon={ImageIcon} title={t("No banners yet")}>
              <button type="button" className="mt-2" onClick={() => setEditing("new")}>
                {t("Add a banner")}
              </button>
            </Nothing>
          )}
          {all.length > 0 && shown.length === 0 && <Nothing icon={ImageIcon} title={t("None here")} />}
          {shown.length > 0 && (
            <div className="card table-card">
              <div className="thead banners-grid" aria-hidden>
                <span />
                <span>{t("Banner")}</span>
                <span>{t("Place")}</span>
                <span>{t("Dates")}</span>
                <span>{t("A tap goes to")}</span>
                <span>{t("Showing")}</span>
                <span />
              </div>
              {shown.map((banner) => (
                <div key={banner.id} data-banner={banner.placement} className="trow banners-grid">
                  <span className="grid h-10 w-16 place-items-center overflow-hidden rounded-[8px] bg-(--hv) text-[12px] font-semibold text-(--acc)">
                    {banner.image ? <img src={banner.image.url} alt="" className="h-full w-full object-cover" /> : <span className="truncate px-1">{banner.title}</span>}
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="truncate">{banner.title}</strong>
                      <StateBadge state={banner.state} />
                    </span>
                    <span className="only-narrow block truncate text-[13px] text-(--tx3)">
                      {placeSaid(banner.placement)} · {datesLine(banner.starts_at, banner.ends_at)}
                    </span>
                    {isGone(banner.placement) && <span className="block text-[12.5px] text-(--warn)">{t("Shows nowhere: this place is no longer on the home page.")}</span>}
                  </span>
                  <span className="only-wide text-(--tx2)">{placeSaid(banner.placement)}</span>
                  <span className="only-wide text-[13px] text-(--tx2)">{datesLine(banner.starts_at, banner.ends_at)}</span>
                  <span className="only-wide truncate text-[13px] text-(--tx2)">{banner.link ?? "—"}</span>
                  <Switch on={banner.active} label={t("Show {name} in the shop", { name: banner.title })} onChange={(on) => void switchOver(banner, on)} />
                  <button type="button" className="quiet px-2.5!" aria-label={t("Edit {name}", { name: banner.title })} onClick={() => setEditing(banner)}>
                    <Pencil size={15} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {editing && <BannerForm key={editing === "new" ? "new" : editing.id} banner={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={again} />}
    </>
  )
}

/* ── the picture of the home page, to choose a spot ───────────────────── */

const SHAPE: Record<string, string> = {
  slide: "h-16 w-14",
  wide: "h-6 w-full",
  strip: "h-2.5 w-full",
  app: "h-7 w-14",
  pill: "h-5 w-12 rounded-full!",
}

function Drawing({ place }: { place: Place }) {
  const shape = PLACES[place].shape
  const box = "block rounded-[4px] border border-dashed border-current"
  if (shape === "squares") return <span className="grid w-full grid-cols-4 gap-1">{[1, 2, 3, 4].map((n) => <span key={n} className={cn(box, "aspect-square")} />)}</span>
  if (shape === "tiles") return <span className="grid w-full grid-cols-8 gap-0.5">{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <span key={n} className={cn(box, "aspect-square")} />)}</span>
  if (shape === "brands") return <span className="grid w-full grid-cols-3 gap-1">{[1, 2, 3].map((n) => <span key={n} className={cn(box, "h-5")} />)}</span>
  return <span className={cn(box, SHAPE[shape] ?? "h-6 w-full")} />
}

function Spot({ place, chosen, onPick }: { place: Place; chosen: boolean; onPick: (place: Place) => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      aria-label={t(PLACES[place].name)}
      title={t(PLACES[place].name)}
      onClick={() => onPick(place)}
      className={cn("flex! w-full items-center gap-2 rounded-[8px] border! border-transparent! px-2! py-1.5! text-left text-(--acc) hover:bg-(--acc2)", chosen && "border-(--acc)! bg-(--acc2)!")}
    >
      <Drawing place={place} />
    </button>
  )
}

function SpotPicker({ place, onPick }: { place: Place | null; onPick: (place: Place) => void }) {
  const at = place ? spotOf(place) : null
  const info = place ? PLACES[place] : null
  return (
    <div className="grid gap-4 md:grid-cols-[230px_minmax(0,1fr)]">
      <div className="ui-reset rounded-[14px] border border-(--bd) bg-(--card2) p-2">
        <div role="radiogroup" aria-label={t("Where on the home page")} className="grid gap-1">
          {PAGE.map((item) =>
            "part" in item ? (
              <span key={item.part} className="rounded-[6px] bg-(--hv) px-2 py-1 text-[11.5px] font-medium text-(--tx3)">
                {t(item.part)}
              </span>
            ) : (
              <Spot key={item.spot} place={item.spot} chosen={at === item.spot} onPick={onPick} />
            ),
          )}
        </div>
        <div className="mt-2 border-t border-(--bd) pt-2 text-[11.5px] font-medium text-(--tx3)">{t("Not on the home page")}</div>
        <div role="radiogroup" aria-label={t("Not on the home page")} className="mt-1 grid grid-cols-2 gap-1">
          {ELSEWHERE.map((p) => (
            <span key={p} className="grid gap-0.5 text-center text-[11px] text-(--tx3)">
              <Spot place={p} chosen={at === p} onPick={onPick} />
              {t(PLACES[p].name)}
            </span>
          ))}
        </div>
      </div>
      <div className="min-w-0">
        {!info || !place ? (
          <p className="soft m-0">{t("Tap a dashed spot in the picture of the home page.")}</p>
        ) : (
          <div className="card m-0!">
            <p className="m-0 text-[12px] text-(--tx3)">{t("You chose")}</p>
            <p className="m-0 text-[16px] font-semibold">{t(info.name)}</p>
            <p className="mt-1 mb-2 text-(--tx2)">{t(info.says)}</p>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13.5px]">
              <dt className="text-(--tx3)">{t("Pictures")}</dt>
              <dd className="m-0">{countSaid(info.count)}</dd>
              {info.size && (
                <>
                  <dt className="text-(--tx3)">{t("Size")}</dt>
                  <dd className="m-0">
                    {t("Make it about {w} wide and {h} tall", { w: info.size[0], h: info.size[1] })}
                  </dd>
                </>
              )}
              <dt className="text-(--tx3)">{t("On a phone")}</dt>
              <dd className="m-0">{info.phone ? t("The same picture, or a different one you add below") : info.shape === "pill" ? t("The same words") : t("The same picture, made smaller")}</dd>
            </dl>
            {isGone(place) && (
              <p className="mt-2 mb-0 flex items-center gap-1.5 text-(--warn)">
                <TriangleAlert size={15} aria-hidden /> {t("This banner sits at a place that is no longer on the home page, so it shows nowhere.")}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/* ── adding and changing one ─────────────────────────────────────────── */

type LinkKind = "" | "store" | "category" | "other"

function linkKindOf(link: string | null | undefined, handles: string[]): [LinkKind, string] {
  if (!link) return ["", ""]
  if (link === "/store") return ["store", ""]
  const handle = link.match(/^\/categories\/([^/?#]+)$/)?.[1]
  if (handle && handles.includes(handle)) return ["category", handle]
  return ["other", link]
}

const linkOk = (text: string) => (text.startsWith("/") && !text.startsWith("//")) || /^https:\/\/[^/\s]+/.test(text)

function BannerForm({ banner, onClose, onSaved }: { banner: Banner | null; onClose: () => void; onSaved: () => void }) {
  const categories = useLoad(() => get<Schemas["CategoryList"]>("/admin/categories"), [])
  const tops = (categories.data?.categories ?? []).filter((c) => !c.parent_id && c.active)
  const [place, setPlace] = useState<Place | null>(banner?.placement ?? null)
  const [picture, setPicture] = useState<Picture | null>(banner?.image ?? null)
  const [phonePicture, setPhonePicture] = useState<Picture | null>(banner?.image_mobile ?? null)
  const [title, setTitle] = useState(banner?.title ?? "")
  const [button, setButton] = useState(banner?.button_label ?? "")
  const [linkTyped, setLinkTyped] = useState<[LinkKind, string] | null>(null)
  // the category chips need the list first: until something is chosen, the saved link is read against it
  const [kind, linkValue] = linkTyped ?? linkKindOf(banner?.link, tops.map((c) => c.handle))
  const [more, setMore] = useState(!!(banner?.starts_at || banner?.ends_at || banner?.image_mobile || banner?.rank))
  const [starts, setStarts] = useState(banner?.starts_at ? dhakaMinute(banner.starts_at) : "")
  const [ends, setEnds] = useState(banner?.ends_at ? dhakaMinute(banner.ends_at) : "")
  const [rank, setRank] = useState(String(banner?.rank ?? 0))
  const [active, setActive] = useState(banner?.active ?? true)
  const [key] = useState(newKey)

  const info = place ? PLACES[place] : null
  const pill = place === "pill"
  const slide = place === "slide"
  const link = kind === "store" ? "/store" : kind === "category" ? `/categories/${linkValue}` : kind === "other" ? linkValue.trim() : ""
  // the boxes on the screen just now: a refusal about one of them is shown under it
  const action = useAction([
    "placement",
    "title",
    ...(place && !pill && info?.size ? ["image"] : []),
    ...(slide && link ? ["button_label"] : []),
    ...(kind === "other" ? ["link"] : []),
    ...(more ? ["starts_at", "ends_at", "rank"] : []),
    ...(more && info?.phone ? ["image_mobile"] : []),
  ])
  const missing = !place
    ? "Choose where it shows"
    : info?.size && !pill && !picture
      ? "Choose the picture first"
      : !title.trim()
        ? pill
          ? "Type the pill's word"
          : "Say what the picture shows"
        : kind === "other" && !linkOk(link)
          ? "Type where a tap goes"
          : kind === "category" && !linkValue
            ? "Choose the category"
            : !datesOk(starts, ends)
              ? "Check the dates"
              : !/^\d{1,4}$/.test(rank.trim())
                ? "The position is a number"
                : ""

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!place || missing) return
    void action.run(async () => {
      const values = {
        title: title.trim(),
        image: pill ? null : (picture?.path ?? null),
        image_mobile: info?.phone ? (phonePicture?.path ?? null) : null,
        link: link || null,
        button_label: slide ? button.trim() || null : null,
        placement: place,
        active,
        starts_at: fromDhakaMinute(starts),
        ends_at: fromDhakaMinute(ends),
        rank: Number(rank.trim()),
      }
      if (banner) await post(`/admin/banners/${banner.id}`, values satisfies Schemas["BannerChange"])
      else await post("/admin/banners", { ...values, key } satisfies Schemas["NewBanner"])
      toast(t("Banner saved"))
      onSaved()
      onClose()
    })
  }
  const deleteIt = () =>
    void action.run(async () => {
      if (!banner) return
      await remove(`/admin/banners/${banner.id}`)
      toast(t("Banner deleted"))
      onSaved()
      onClose()
    })

  return (
    <Drawer wide title={banner ? t("Edit banner") : t("New banner")} sub={banner ? `${banner.title} · ${placeSaid(banner.placement)}` : undefined} onClose={onClose}>
      <form onSubmit={save}>
        <h2 className="step-title">{t("1. Where does it show?")}</h2>
        <SpotPicker place={place} onPick={setPlace} />
        <FieldError of={action} name="placement" />

        {place && !pill && info?.size && (
          <>
            <h2 className="step-title">{t("2. Choose the picture")}</h2>
            <PicturePicker label={t("Picture")} hint={pictureHint(place)} picture={picture} ratio={info.size[0] / info.size[1]} onChange={setPicture} onError={action.setError} />
            <FieldError of={action} name="image" />
          </>
        )}
        {place && (
          <>
            {pill ? <h2 className="step-title">{t("2. What does the pill say?")}</h2> : <h2 className="step-title">{slide ? t("Headline") : t("What does it say?")}</h2>}
            <Field label={pill ? t("One or two words") : slide ? t("Headline on the slide") : t("What the picture shows (read out to people who cannot see it)")}>
              <input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} {...action.box("title")} />
              <FieldError of={action} name="title" />
            </Field>
            {slide && link && (
              <Field label={t("Button words (optional)")}>
                <input maxLength={40} placeholder="Shop now" value={button} onChange={(e) => setButton(e.target.value)} {...action.box("button_label")} />
                <FieldError of={action} name="button_label" />
              </Field>
            )}

            <h2 className="step-title">{slide ? t("3. Where does a tap on the button take the shopper?") : t("3. Where does a tap take the shopper?")}</h2>
            <div role="radiogroup" aria-label={t("Where a tap goes")} className="row">
              {(
                [
                  ["", "Nowhere"],
                  ["store", "All products"],
                  ["category", "A category"],
                  ["other", "Something else"],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={kind === value} className={cn("chip quiet", kind === value && "chosen")} onClick={() => setLinkTyped([value, value === kind ? linkValue : ""])}>
                  {t(label)}
                </button>
              ))}
            </div>
            {kind === "category" && (
              <div role="radiogroup" aria-label={t("Category")} className="row">
                {tops.length === 0 && <span className="soft">{t("No categories yet.")}</span>}
                {tops.map((c) => (
                  <button key={c.id} type="button" role="radio" aria-checked={linkValue === c.handle} className={cn("chip quiet", linkValue === c.handle && "chosen")} onClick={() => setLinkTyped(["category", c.handle])}>
                    {c.name}
                  </button>
                ))}
              </div>
            )}
            {kind === "other" && (
              <Field label={t("A page of the shop, or a full https:// address")}>
                <input placeholder="/products/…" value={linkValue} onChange={(e) => setLinkTyped(["other", e.target.value])} {...action.box("link")} />
                <FieldError of={action} name="link" />
              </Field>
            )}

            {more ? (
              <>
                <h2 className="step-title">{t("Dates and more")}</h2>
                <DateFields starts={starts} ends={ends} onStarts={setStarts} onEnds={setEnds} of={action} />
                <Field label={t("Position among the banners here (lower shows first)")}>
                  <input inputMode="numeric" className="max-w-[140px]" value={rank} onChange={(e) => setRank(e.target.value)} {...action.box("rank")} />
                  <FieldError of={action} name="rank" />
                </Field>
                {info?.phone && <PicturePicker label={t("A different picture for phones (optional)")} hint={t("Make it about 800 wide and 400 tall.")} picture={phonePicture} ratio={2} onChange={setPhonePicture} onError={action.setError} />}
                {info?.phone && <FieldError of={action} name="image_mobile" />}
              </>
            ) : (
              <p className="soft">
                {t("Shows from now until you switch it off.")}{" "}
                <button type="button" className="link" onClick={() => setMore(true)}>
                  {info?.phone ? t("Set dates (or add a phone picture)") : t("Set dates")}
                </button>
              </p>
            )}
          </>
        )}

        <Problem text={action.error} />
        <div className="buy-foot">
          <label className="flex items-center gap-2 text-[14px]">
            <Switch on={active} label={t("Showing in the shop")} onChange={setActive} />
            {active ? t("Showing in the shop") : t("Hidden for now")}
          </label>
          <span className="mr-auto" />
          {missing && <span className="soft">{t(missing)}</span>}
          <button type="submit" disabled={action.busy || !!missing}>
            {t("Save banner")}
          </button>
          {banner && <Sure label={t("Delete")} ask={t("Tap again to delete it")} disabled={action.busy} onYes={deleteIt} />}
        </div>
      </form>
    </Drawer>
  )
}
