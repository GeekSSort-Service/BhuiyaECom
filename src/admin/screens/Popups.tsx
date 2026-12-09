// Popups (spec/08 §2.15): a small offer that pops up for shoppers. The website shows one per visit at most, and never
// while paying. The form asks what it says, a code, when it appears and a colour; the rest is optional.

import { AppWindow, CalendarClock, Pencil, Plus, Radio, TriangleAlert, ZapOff } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Drawer, Loading, Nothing, PageHead, Segmented, StatTabs, toast, useKey } from "../components/ui/kit"
import { DateFields, PicturePicker, StateBadge, Switch, datesLine, datesOk, groupOf, type Group, type Picture } from "../components/ui/showing"
import { dhakaMinute, fromDhakaMinute } from "../logic/day"
import { newKey } from "../logic/key"
import { words } from "../lang"
import { cn } from "../lib/utils"
import { Field, FieldError, Problem, Sure, useAction, useLoad } from "../ui"

type Popup = Schemas["Popup"]
type Trigger = Schemas["PopupTrigger"]
type Theme = Schemas["PopupTheme"]
type PageName = Schemas["PopupPage"]
type Style = Schemas["PopupStyle"]

const t = words("website")

const TRIGGERS: [Trigger, string][] = [
  ["delay", "After a short wait"],
  ["exit_intent", "When they are leaving"],
  ["after_order", "After they order"],
]

const THEMES: [Theme, string][] = [
  ["green", "Green"],
  ["lime", "Lime"],
  ["ink", "Black"],
  ["white", "White"],
]

/** Colours of the preview: background, text, button. */
const LOOK: Record<Theme, [string, string, string]> = {
  green: ["#166534", "#ffffff", "#bef264"],
  lime: ["#d9f99d", "#1a2e05", "#166534"],
  ink: ["#111214", "#ffffff", "#bef264"],
  white: ["#ffffff", "#111214", "#166534"],
}

const PAGES: [PageName, string][] = [
  ["all", "Every page"],
  ["home", "Home page"],
  ["product", "Product pages"],
  ["category", "Category and shop pages"],
  ["blog", "Blog"],
]

const BUTTON_GOES: [string, string][] = [
  ["/store", "All products"],
  ["/", "The home page"],
  ["/bundles", "Bundles"],
]

function whenWords(p: Popup) {
  const trigger = p.trigger === "delay" ? t("After a wait on the page ({n}s)", { n: p.delay_seconds }) : p.trigger === "exit_intent" ? t("When leaving the page") : t("After an order")
  const pages = p.trigger === "after_order" ? "" : p.pages.map((page) => t(PAGES.find(([k]) => k === page)?.[1] ?? page)).join(", ")
  const again = p.frequency_days === 0 ? t("every visit") : t.count(p.frequency_days, "again after {n} day", "again after {n} days")
  return [trigger, pages, again].filter(Boolean).join(" · ")
}

export function Popups() {
  const { data, error, again } = useLoad(() => get<Schemas["Popups"]>("/admin/popups"), [])
  const [only, setOnly] = useState<Group | null>(null)
  const [editing, setEditing] = useState<Popup | "new" | null>(null)
  useKey("n", () => setEditing("new"))
  const all = data?.popups ?? []
  const count = (group: Group) => all.filter((p) => groupOf(p.state) === group).length
  const shown = only ? all.filter((p) => groupOf(p.state) === only) : all

  const switchOver = async (popup: Popup, active: boolean) => {
    try {
      await post(`/admin/popups/${popup.id}`, { active } satisfies Schemas["PopupChange"])
      toast(active ? t("{name}: showing in the shop", { name: popup.name }) : t("{name}: hidden", { name: popup.name }))
      again()
    } catch (problem) {
      toast((problem as Error).message, true)
    }
  }

  return (
    <>
      <PageHead title={t("Popups")} icon={AppWindow} sub={t("A small offer that pops up for shoppers. They see one per visit at most, and never while paying.")}>
        {!editing && (
          <button type="button" onClick={() => setEditing("new")}>
            <Plus size={16} aria-hidden /> {t("Add popup")}
          </button>
        )}
      </PageHead>
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && (
        <>
          <StatTabs
            label={t("Popups by state")}
            value={only}
            onChange={(key) => setOnly(only === key ? null : key)}
            items={[
              { key: "live", label: t("Live"), count: count("live"), hint: t("showing now"), icon: Radio, tone: "good" },
              { key: "scheduled", label: t("Scheduled"), count: count("scheduled"), hint: t("start later"), icon: CalendarClock, tone: "warn" },
              { key: "off", label: t("Off or ended"), count: count("off"), hint: t("not showing"), icon: ZapOff, tone: "plain" },
            ]}
          />
          {all.length === 0 && (
            <Nothing icon={AppWindow} title={t("No popups yet")}>
              <button type="button" className="mt-2" onClick={() => setEditing("new")}>
                {t("Add a popup")}
              </button>
            </Nothing>
          )}
          {all.length > 0 && shown.length === 0 && <Nothing icon={AppWindow} title={t("None here")} />}
          {shown.length > 0 && (
            <div className="card table-card">
              <div className="thead popups-grid" aria-hidden>
                <span>{t("Popup")}</span>
                <span>{t("When it appears")}</span>
                <span>{t("Dates")}</span>
                <span>{t("Showing")}</span>
                <span />
              </div>
              {shown.map((popup) => (
                <div key={popup.id} data-popup={popup.trigger} className="trow popups-grid">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="truncate">{popup.name}</strong>
                      <StateBadge state={popup.state} />
                    </span>
                    <span className="block truncate text-[13px] text-(--tx2)">
                      {popup.headline}
                      {popup.code && ` · ${t("code {code}", { code: popup.code })}`}
                    </span>
                    <span className="only-narrow block truncate text-[13px] text-(--tx3)">{whenWords(popup)}</span>
                  </span>
                  <span className="only-wide text-[13px] text-(--tx2)">{whenWords(popup)}</span>
                  <span className="only-wide text-[13px] text-(--tx2)">{datesLine(popup.starts_at, popup.ends_at)}</span>
                  <Switch on={popup.active} label={t("Show {name} in the shop", { name: popup.name })} onChange={(on) => void switchOver(popup, on)} />
                  <button type="button" className="quiet px-2.5!" aria-label={t("Edit {name}", { name: popup.name })} onClick={() => setEditing(popup)}>
                    <Pencil size={15} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {editing && <PopupForm key={editing === "new" ? "new" : editing.id} popup={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={again} />}
    </>
  )
}

/** One of the shop's codes that are on, or none: picked, never typed, so a typo cannot promise a discount the bag
 *  refuses. The server checks it too. */
function CodePicker({ code, onCode }: { code: string; onCode: (code: string) => void }) {
  const { data } = useLoad(() => get<Schemas["DiscountCodes"]>("/admin/discounts"), [])
  const live = (data?.discounts ?? []).filter((c) => c.active && c.state !== "ended" && c.state !== "used_up").map((c) => c.code)
  // an older popup whose code was switched off since still shows it, marked
  const gone = code !== "" && data !== null && !live.includes(code)
  return (
    <>
      <div role="radiogroup" aria-label={t("Discount code")} className="row">
        <button type="button" role="radio" aria-checked={code === ""} className={cn("chip quiet", code === "" && "chosen")} onClick={() => onCode("")}>
          {t("No code")}
        </button>
        {live.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={code === c} className={cn("chip quiet font-mono", code === c && "chosen")} onClick={() => onCode(c)}>
            {c}
          </button>
        ))}
        {gone && (
          <button type="button" role="radio" aria-checked className="chip quiet chosen font-mono">
            {code} · {t("off now")}
          </button>
        )}
        <a className="button quiet" href="#/discounts">
          {t("Make a new code")}
        </a>
      </div>
      {gone && <p className="note">{t("This code is switched off or deleted: shoppers would be refused. Pick another or no code.")}</p>}
    </>
  )
}

/** What shoppers see, drawn from the form as it is now. */
function Preview({ headline, body, code, theme, style, picture, button }: { headline: string; body: string; code: string; theme: Theme; style: Style; picture: Picture | null; button: string }) {
  const [bg, fg, accent] = LOOK[theme]
  const side = style.picture === "side" && picture
  return (
    <div className="xl:sticky xl:top-0">
      <p className="soft mt-0 mb-2">{t("This is what shoppers see")}</p>
      <div className={cn("overflow-hidden rounded-[16px] shadow-(--shadow)", theme === "white" && "border border-(--bd2)")} style={{ background: bg, color: fg }}>
        <div className={cn(side ? "grid grid-cols-[40%_1fr]" : "block")}>
          {picture && <img src={picture.url} alt="" className={cn("w-full object-cover", side ? "h-full" : "max-h-[160px]")} />}
          <div className={cn("p-4", style.align === "center" && "text-center")}>
            <p className="m-0 text-[18px] leading-tight font-bold">{headline || t("Your headline")}</p>
            {body && <p className="mt-2 mb-0 text-[14px] opacity-90">{body}</p>}
            {code && <p className="mt-3 mb-0 inline-block rounded-[8px] border border-dashed px-3 py-1 font-mono font-bold tracking-wider">{code.trim().toUpperCase()}</p>}
            <div className={cn("mt-3", style.align === "center" && "flex justify-center")}>
              <span className="inline-block rounded-[10px] px-4 py-2 text-[14px] font-semibold" style={style.button === "filled" ? { background: accent, color: theme === "lime" || theme === "white" ? "#ffffff" : "#111214" } : { border: `2px solid ${accent}`, color: fg }}>
                {button || "Shop now"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function PopupForm({ popup, onClose, onSaved }: { popup: Popup | null; onClose: () => void; onSaved: () => void }) {
  const [headline, setHeadline] = useState(popup?.headline ?? "")
  const [body, setBody] = useState(popup?.body ?? "")
  const [code, setCode] = useState(popup?.code ?? "")
  const [trigger, setTrigger] = useState<Trigger>(popup?.trigger ?? "delay")
  const [theme, setTheme] = useState<Theme>(popup?.theme ?? "green")
  const [buttonWords, setButtonWords] = useState(popup?.cta_label ?? "")
  const known = BUTTON_GOES.some(([path]) => path === (popup?.cta_url ?? "/store"))
  const [goes, setGoes] = useState(known ? (popup?.cta_url ?? "/store") : "other")
  const [goesTyped, setGoesTyped] = useState(known ? "" : (popup?.cta_url ?? ""))
  const [delay, setDelay] = useState(String(popup?.delay_seconds ?? 30))
  const [pages, setPages] = useState<PageName[]>(popup?.pages ?? ["all"])
  const [days, setDays] = useState(String(popup?.frequency_days ?? 7))
  const [starts, setStarts] = useState(popup?.starts_at ? dhakaMinute(popup.starts_at) : "")
  const [ends, setEnds] = useState(popup?.ends_at ? dhakaMinute(popup.ends_at) : "")
  const [picture, setPicture] = useState<Picture | null>(popup?.image ?? null)
  const [style, setStyle] = useState<Style>(popup?.style ?? { picture: "top", align: "left", button: "filled" })
  const [active, setActive] = useState(popup?.active ?? false)
  const [more, setMore] = useState(!!popup && !!(popup.cta_label || popup.image || popup.starts_at || popup.ends_at || !known || popup.frequency_days !== 7 || popup.pages.join() !== "all"))
  const [key] = useState(newKey)
  // the boxes on the screen just now: a refusal about one of them is shown under it
  const action = useAction([
    "headline",
    "body",
    "code",
    ...(more ? ["cta_label", "frequency_days", "starts_at", "ends_at", "image"] : []),
    ...(more && goes === "other" ? ["cta_url"] : []),
    ...(more && trigger === "delay" ? ["delay_seconds"] : []),
  ])

  const url = goes === "other" ? goesTyped.trim() : goes
  const whole = (text: string, most: number) => /^\d{1,3}$/.test(text.trim()) && Number(text) <= most
  const missing = !headline.trim()
    ? "Type what the popup says"
    : !datesOk(starts, ends)
      ? "Check the dates"
      : goes === "other" && !((url.startsWith("/") && !url.startsWith("//")) || /^https:\/\/[^/\s]+/.test(url))
        ? "Type where the button goes"
        : !whole(delay, 600)
          ? "Wait 0 to 600 seconds"
          : !whole(days, 365)
            ? "Stay away 0 to 365 days"
            : ""

  const togglePage = (page: PageName) => {
    if (page === "all") return setPages(["all"])
    const rest = pages.filter((p) => p !== "all")
    const next = rest.includes(page) ? rest.filter((p) => p !== page) : [...rest, page]
    setPages(next.length ? next : ["all"])
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (missing) return
    void action.run(async () => {
      const values = {
        // the list shows it: the start of the headline
        name: Array.from(headline.trim()).slice(0, 60).join(""),
        headline: headline.trim(),
        body: body.trim() || null,
        code: code.trim() || null,
        trigger,
        delay_seconds: Number(delay),
        pages,
        frequency_days: Number(days),
        image: picture?.path ?? null,
        cta_label: buttonWords.trim() || null,
        cta_url: url || null,
        theme,
        style,
        active,
        starts_at: fromDhakaMinute(starts),
        ends_at: fromDhakaMinute(ends),
      }
      if (popup) await post(`/admin/popups/${popup.id}`, values satisfies Schemas["PopupChange"])
      else await post("/admin/popups", { ...values, key } satisfies Schemas["NewPopup"])
      toast(t("Popup saved"))
      onSaved()
      onClose()
    })
  }
  const deleteIt = () =>
    void action.run(async () => {
      if (!popup) return
      await remove(`/admin/popups/${popup.id}`)
      toast(t("Popup deleted"))
      onSaved()
      onClose()
    })

  return (
    <Drawer wide title={popup ? t("Edit popup") : t("New popup")} sub={popup?.name} onClose={onClose}>
      <form onSubmit={save} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 xl:order-2">
          <Preview headline={headline} body={body} code={code} theme={theme} style={style} picture={picture} button={buttonWords} />
        </div>
        <div className="min-w-0 xl:order-1">
          <h2 className="step-title">{t("1. What does it say?")}</h2>
          <Field label={t("Headline")}>
            <input required maxLength={200} value={headline} onChange={(e) => setHeadline(e.target.value)} {...action.box("headline")} />
            <FieldError of={action} name="headline" />
          </Field>
          <Field label={t("More words (optional)")}>
            <textarea rows={2} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} {...action.box("body")} />
            <FieldError of={action} name="body" />
          </Field>

          <h2 className="step-title">{t("2. Give a discount code?")}</h2>
          <CodePicker code={code} onCode={setCode} />
          <FieldError of={action} name="code" />

          <h2 className="step-title">{t("3. When should it appear?")}</h2>
          <Segmented label={t("When it appears")} value={trigger} onChange={setTrigger} options={TRIGGERS.map(([value, label]) => [value, t(label)] as const)} />

          <h2 className="step-title">{t("4. Choose a colour")}</h2>
          <div role="radiogroup" aria-label={t("Colour")} className="row">
            {THEMES.map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={theme === value} className={cn("chip quiet", theme === value && "chosen")} onClick={() => setTheme(value)}>
                <span aria-hidden className="inline-block h-3.5 w-3.5 rounded-full border border-(--bd2)" style={{ background: LOOK[value][0] }} />
                {t(label)}
              </button>
            ))}
          </div>

          {more ? (
            <>
              <h2 className="step-title">{t("The button")}</h2>
              <div className="fields">
                <Field label={t("Words on the button")}>
                  <input maxLength={40} placeholder="Shop now" value={buttonWords} onChange={(e) => setButtonWords(e.target.value)} {...action.box("cta_label")} />
                  <FieldError of={action} name="cta_label" />
                </Field>
                <Field label={t("The button opens")}>
                  <select value={goes} onChange={(e) => setGoes(e.target.value)}>
                    {BUTTON_GOES.map(([path, label]) => (
                      <option key={path} value={path}>
                        {t(label)}
                      </option>
                    ))}
                    <option value="other">{t("Something else")}</option>
                  </select>
                </Field>
              </div>
              {goes === "other" && (
                <Field label={t("A page of the shop, or a full https:// address")}>
                  <input placeholder="/products/…" value={goesTyped} onChange={(e) => setGoesTyped(e.target.value)} {...action.box("cta_url")} />
                  <FieldError of={action} name="cta_url" />
                </Field>
              )}

              <h2 className="step-title">{t("When and where")}</h2>
              <div className="fields">
                {trigger === "delay" && (
                  <Field label={t("Wait this many seconds")}>
                    <input inputMode="numeric" value={delay} onChange={(e) => setDelay(e.target.value)} {...action.box("delay_seconds")} />
                    <FieldError of={action} name="delay_seconds" />
                  </Field>
                )}
                <Field label={t("After closing, stay away (days; 0 = every visit)")}>
                  <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} {...action.box("frequency_days")} />
                  <FieldError of={action} name="frequency_days" />
                </Field>
              </div>
              {trigger === "delay" && Number(delay) < 20 && (
                <p className="soft flex items-center gap-1.5 text-(--warn)!">
                  <TriangleAlert size={14} aria-hidden /> {t("Under 20 seconds, shoppers have hardly started looking.")}
                </p>
              )}
              {trigger !== "after_order" && (
                <div role="group" aria-label={t("Show it on")} className="row">
                  {PAGES.map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={pages.includes(value)} className={cn("chip quiet", pages.includes(value) && "chosen")} onClick={() => togglePage(value)}>
                      {t(label)}
                    </button>
                  ))}
                </div>
              )}
              <DateFields starts={starts} ends={ends} onStarts={setStarts} onEnds={setEnds} of={action} />

              <h2 className="step-title">{t("Picture and look")}</h2>
              <PicturePicker label={t("Picture (optional)")} picture={picture} ratio={style.picture === "side" ? 0.8 : 2} onChange={setPicture} onError={action.setError} />
              <FieldError of={action} name="image" />
              <div className="grid gap-2">
                <Segmented label={t("Picture goes")} value={style.picture} onChange={(picture) => setStyle({ ...style, picture })} options={[["top", t("Above the text")], ["side", t("Beside the text")]] as const} />
                <Segmented label={t("Text")} value={style.align} onChange={(align) => setStyle({ ...style, align })} options={[["left", t("Left")], ["center", t("Centred")]] as const} />
                <Segmented label={t("Button")} value={style.button} onChange={(button) => setStyle({ ...style, button })} options={[["filled", t("Filled")], ["outline", t("Outline")]] as const} />
              </div>
            </>
          ) : (
            <p className="soft">
              {t("The button says “Shop now” and opens the shop.")}{" "}
              <button type="button" className="link" onClick={() => setMore(true)}>
                {t("Change the button, add a picture, set dates or pages")}
              </button>
            </p>
          )}
        </div>

        <div className="min-w-0 xl:order-3 xl:col-span-2">
          <Problem text={action.error} />
          <div className="buy-foot">
            <label className="flex items-center gap-2 text-[14px]">
              <Switch on={active} label={t("Showing in the shop")} onChange={setActive} />
              {active ? t("Showing in the shop") : t("Hidden for now")}
            </label>
            <span className="mr-auto" />
            {missing && <span className="soft">{t(missing)}</span>}
            <button type="submit" disabled={action.busy || !!missing}>
              {t("Save popup")}
            </button>
            {popup && <Sure label={t("Delete")} ask={t("Tap again to delete it")} disabled={action.busy} onYes={deleteIt} />}
          </div>
        </div>
      </form>
    </Drawer>
  )
}
