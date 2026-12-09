// Settings, one page for everything that can be changed: a list of sections, and the chosen one beside it (on a phone,
// the list first and then the section). The old admin split this into Settings and Shop settings (spec/08 §5, spec/07);
// the old addresses of Shop settings lead here.

import { Banknote, Check, Clock, Globe, Info, KeyRound, Languages, LaptopMinimal, LogOut, Moon, Scale, Store, Sun, Truck, Type, Users, type LucideIcon } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { get, post, token, type Schemas } from "../api"
import { Badge, PageHead, toast } from "../components/ui/kit"
import { cn } from "../lib/utils"
import { savedTheme, applyTheme, type Theme } from "../logic/theme"
import { Delivery } from "./Delivery"
import { ShopRules } from "./ShopRules"
import { Staff } from "./Staff"
import { WebsiteWords } from "./WebsiteWords"
import { FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { useLang, when, words, type Lang } from "../lang"
import { saveLanguage } from "../lang/sync"
import { COLOURS, FIRST_COLOUR, applyColour, rgb } from "../logic/colour"
import { saveColour } from "../logic/colour-sync"

const t = words("settings")

const THEMES: [Theme, string, LucideIcon, string][] = [
  ["system", "Like this device", LaptopMinimal, "Light by day, dark at night, as the computer or phone is set"],
  ["light", "Light", Sun, "Always light"],
  ["dark", "Dark", Moon, "Always dark: easier on the eyes in a dim shop"],
]

const until = (at: string) => when(at, { weekday: "short", hour: "2-digit", minute: "2-digit" })

type SectionKey = "shop" | "delivery" | "words" | "staff" | "rules" | "appearance" | "sign-in" | "system"
// the most used first; the fixed facts last
const SECTIONS: [SectionKey, string, string, LucideIcon][] = [
  ["shop", "Shop details", "Name, phone and address: on invoices and labels", Store],
  ["delivery", "Delivery", "Inside Dhaka, outside Dhaka, free delivery", Truck],
  ["staff", "Staff", "Who may sign in, and what they may use", Users],
  ["appearance", "Appearance", "Language, and light, dark or like this device", Sun],
  ["rules", "Shop rules", "The till: which screen it shows, a cashier's discount limit, the day-closed SMS", Scale],
  ["words", "Website words", "The shop window, and the words on every product page", Type],
  ["sign-in", "Your sign-in", "When it ends; sign out on every device", KeyRound],
  ["system", "Money and time", "The fixed facts the shop runs on", Info],
]
const isSection = (text: string | undefined): text is SectionKey => SECTIONS.some(([key]) => key === text)

function Panel({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2 className="m-0!">{title}</h2>
      <p className="soft mt-0.5! mb-4!">{sub}</p>
      {children}
    </section>
  )
}

function Fact({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-t border-(--bd) py-3 first:border-t-0 first:pt-0 last:pb-0">
      <Icon size={17} className="mt-0.5 flex-none text-(--tx3)" aria-hidden />
      <span className="w-40 flex-none text-(--tx2)">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  )
}

export function Settings({ me, section, onShopNamed, onSignedOut }: { me: Schemas["Staff"]; section?: string; onShopNamed: (name: string | null) => void; onSignedOut: () => void }) {
  const owner = me.role === "owner"
  const open: SectionKey = isSection(section) ? section : "shop"
  const tabs = useRef<HTMLElement>(null)
  // on a phone the row is wider than the screen: bring the open tab into view
  useEffect(() => {
    tabs.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" })
  }, [open])
  return (
    <>
      {/* one row of tabs, not a second menu beside the main one; it scrolls sideways on a phone */}
      <nav ref={tabs} aria-label={t("Settings")} className="settings-tabs">
        <h1 className="settings-tabs-title">{t("Settings")}</h1>
        {SECTIONS.map(([key, title, about, Icon]) => (
          <a key={key} href={`#/settings/${key}`} title={t(about)} aria-current={open === key ? "page" : undefined}>
            <Icon size={16} aria-hidden /> {t(title)}
          </a>
        ))}
      </nav>
      {open === "shop" && <ShopSection owner={owner} onShopNamed={onShopNamed} />}
      {open === "delivery" && <Delivery />}
      {open === "words" && <WebsiteWords />}
      {open === "staff" && <Staff me={me.id} />}
      {open === "rules" && <ShopRules />}
      {open === "appearance" && <Appearance owner={owner} />}
      {open === "sign-in" && <SignIn me={me} onSignedOut={onSignedOut} />}
      {open === "system" && <System />}
    </>
  )
}

const LANGUAGES: [Lang, string, string][] = [
  ["en", "English", "Every screen in English"],
  ["bn", "বাংলা", "সব স্ক্রিন বাংলায়; টাকা আর তারিখ বাংলা অঙ্কে"],
]

/** The shop's language: the owner's choice, for every member of staff (spec/08 §1.7). */
function Language({ owner }: { owner: boolean }) {
  const lang = useLang()
  const action = useAction()
  const choose = (next: Lang) => {
    if (next === lang || action.busy) return
    action.run(async () => {
      await saveLanguage(next)
      toast(next === "bn" ? "ভাষা বদলানো হয়েছে: বাংলা" : "Language changed: English")
    })
  }
  return (
    <Panel title={t("Language")} sub={owner ? t("For the whole shop: every member of staff sees the screens in this language. Printed invoices and labels stay in English.") : t("The owner chooses the language for the whole shop.")}>
      <div role="radiogroup" aria-label={t("Language")} className="ui-reset grid gap-2 sm:grid-cols-2">
        {LANGUAGES.map(([value, label, about]) => (
          <button
            key={value}
            type="button"
            role="radio"
            lang={value}
            aria-checked={lang === value}
            disabled={!owner || action.busy}
            onClick={() => choose(value)}
            className={cn("flex! items-start justify-start! gap-3 rounded-[14px] border! border-(--bd)! p-3.5! text-left hover:bg-(--hv)", lang === value && "border-(--acc)! bg-(--acc2)! ring-2 ring-(--acc2)")}
          >
            {lang === value ? <Check size={19} className="mt-0.5 flex-none text-(--acc)" aria-hidden /> : <Languages size={19} className="mt-0.5 flex-none text-(--tx3)" aria-hidden />}
            <span>
              <span className="block font-semibold">{label}</span>
              <span className="block text-[12.5px] text-(--tx3)">{about}</span>
            </span>
          </button>
        ))}
      </div>
      <Problem text={action.error} />
    </Panel>
  )
}

function Appearance({ owner }: { owner: boolean }) {
  const [theme, setTheme] = useState(savedTheme)
  const choose = (next: Theme) => {
    setTheme(next)
    applyTheme(next)
  }
  return (
    <>
      <PageHead title={t("Appearance")} icon={Sun} sub={t("The language of these screens, for the whole shop, and their colours on this device. Printed pages are always black on white.")} />
      <Language owner={owner} />
      <ShopColour owner={owner} />
      <Panel title={t("Colours")} sub={t("Saved on this device only. Pick one; it changes at once.")}>
        <div role="radiogroup" aria-label={t("Colours")} className="ui-reset grid gap-2 sm:grid-cols-3">
          {THEMES.map(([value, label, Icon, about]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={theme === value}
              onClick={() => choose(value)}
              className={cn("flex! items-start justify-start! gap-3 rounded-[14px] border! border-(--bd)! p-3.5! text-left hover:bg-(--hv)", theme === value && "border-(--acc)! bg-(--acc2)! ring-2 ring-(--acc2)")}
            >
              <Icon size={19} className={cn("mt-0.5 flex-none", theme === value ? "text-(--acc)" : "text-(--tx3)")} aria-hidden />
              <span>
                <span className="block font-semibold">{t(label)}</span>
                <span className="block text-[12.5px] text-(--tx3)">{t(about)}</span>
              </span>
            </button>
          ))}
        </div>
      </Panel>
    </>
  )
}

function SignIn({ me, onSignedOut }: { me: Schemas["Staff"]; onSignedOut: () => void }) {
  const session = useLoad(() => get<Schemas["Me"]>("/admin/me"), [])
  const everywhere = useAction()
  const signOutEverywhere = () =>
    everywhere.run(async () => {
      await post("/admin/logout-everywhere")
      token.clear()
      onSignedOut()
    })
  return (
    <>
      <PageHead title={t("Your sign-in")} icon={KeyRound} sub={t("This computer or phone, and every other place you are signed in.")} />
      <Panel title={t("Signed in as")} sub={t("Your name and role are set on the Staff section by an owner.")}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-11 w-11 flex-none place-items-center rounded-full bg-(--acc2) text-[17px] font-semibold text-(--acc)" aria-hidden>
            {me.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="mr-auto min-w-0">
            <div className="flex items-center gap-2 font-semibold">
              {me.name} <Badge tone={me.role === "owner" ? "good" : "plain"}>{t(me.role)}</Badge>
            </div>
            <div className="soft truncate">{me.email}</div>
          </div>
        </div>
        <p className="mt-3! mb-0">
          {session.data?.session_ends_at ? (
            t.node("Signed in until {time}, Dhaka time. A sign-in lasts 10 hours; then the screens ask for your password again.", { time: <strong>{until(session.data.session_ends_at)}</strong> })
          ) : (
            <span className="soft">…</span>
          )}
        </p>
      </Panel>
      <Panel title={t("Signing out")} sub={t("Lost a phone, or left a computer signed in? Sign out on every device.")}>
        <Problem text={everywhere.error} />
        <div className="row mb-0!">
          <button type="button" className="quiet" onClick={onSignedOut}>
            <LogOut size={15} aria-hidden /> {t("Sign out here")}
          </button>
          <Sure label={t("Sign out on every device")} ask={t("Tap again: every device signs out, this one too")} disabled={everywhere.busy} onYes={signOutEverywhere} />
        </div>
        <p className="soft mt-3! mb-0">{t("To get a new password, ask another owner (Staff section), or whoever runs the server.")}</p>
      </Panel>
    </>
  )
}

function System() {
  const shop = useLoad(() => get<Schemas["ShopSettings"]>("/admin/settings"), [])
  return (
    <>
      <PageHead title={t("Money, time and payments")} icon={Info} sub={t("Fixed facts the shop runs on. They are set where the server is installed, not here.")} />
      <Panel title={t("How the shop counts")} sub={t("Every figure, report and day on these screens follows these.")}>
        <Problem text={shop.error} />
        <Fact icon={Banknote} label={t("Money")}>
          {t("Taka (৳), kept to the paisa; shown with lakh commas, like ৳1,02,640")}
        </Fact>
        <Fact icon={Clock} label={t("Business day")}>
          {t("A Dhaka day, midnight to midnight (Asia/Dhaka). “Today” on the dashboard and in reports is this day.")}
        </Fact>
        <Fact icon={Banknote} label={t("Payment")}>
          {t("Cash on delivery. An order counts as paid when it is delivered. bKash and cards come later.")}
        </Fact>
        <Fact icon={Globe} label={t("Website orders")}>
          {shop.data ? shop.data.website_open ? <Badge tone="good">{t("Open: the website can place orders")}</Badge> : <Badge tone="bad">{t("Closed: the website key is not set on the server")}</Badge> : "…"}
        </Fact>
      </Panel>
    </>
  )
}

type Detail = Exclude<keyof Schemas["ShopChange"], never>
type Box = { key: Detail; label: string; hint?: string; long?: boolean; type?: "tel" | "email" | "url"; bangla?: boolean }
type Group = { title: string; shows: string; boxes: Box[]; website?: boolean }

/** The old shop's five groups (spec/08 §5 Shop details), each saved on its own. `website`: only the website shows it, so
 * it sits in the fold under the everyday two. */
const GROUPS: Group[] = [
  {
    title: "Name and contact",
    shows: "Name and phone are printed on invoices, packing slips and labels. All of these show on the website's contact page and footer.",
    boxes: [
      { key: "shop_name", label: "Shop name", hint: "Also in the menu and the browser tab" },
      { key: "phone", label: "Phone", type: "tel", hint: "For customers and couriers; on every printout" },
      { key: "alt_phone", label: "Second phone", type: "tel", hint: "Website only" },
      { key: "whatsapp", label: "WhatsApp", type: "tel", hint: "Website only: a chat button" },
      { key: "email", label: "E-mail", type: "email", hint: "On the invoice and the website" },
    ],
  },
  {
    title: "Address and map",
    shows: "The address is printed on invoices and as the sender on labels. The area and map show on the website.",
    boxes: [
      { key: "address", label: "Address", long: true, hint: "Where parcels come from" },
      { key: "area_en", label: "Area", hint: "A short name, like Dhanmondi, Dhaka" },
      { key: "area_bn", label: "Area in Bangla", bangla: true },
      { key: "map_url", label: "Map link", type: "url", hint: "Copy it from Google Maps: Share → Copy link" },
    ],
  },
  {
    title: "Opening hours",
    website: true,
    shows: "On the website's contact page and the product page's help box. Empty: the website's own wording.",
    boxes: [
      { key: "hours_en", label: "Opening hours", hint: "Like: 10 am to 8 pm, every day" },
      { key: "hours_bn", label: "Opening hours in Bangla", bangla: true },
    ],
  },
  {
    title: "Social pages",
    website: true,
    shows: "Buttons in the website's footer. An empty box shows no button.",
    boxes: [
      { key: "facebook", label: "Facebook", type: "url", hint: "facebook.com/yourpage" },
      { key: "instagram", label: "Instagram", type: "url" },
      { key: "youtube", label: "YouTube", type: "url" },
      { key: "tiktok", label: "TikTok", type: "url" },
    ],
  },
  {
    title: "About the shop",
    website: true,
    shows: "The tagline sits under the name in the website's footer; the about text on the contact page.",
    boxes: [
      { key: "tagline_en", label: "Tagline", hint: "One short line, up to 80 letters" },
      { key: "tagline_bn", label: "Tagline in Bangla", bangla: true },
      { key: "about_en", label: "About the shop", long: true, hint: "Up to 300 letters" },
      { key: "about_bn", label: "About the shop in Bangla", long: true, bangla: true },
    ],
  },
]

const LONGEST: Partial<Record<Detail, number>> = { shop_name: 60, phone: 20, alt_phone: 20, whatsapp: 20, email: 100, address: 200, area_en: 60, area_bn: 60, map_url: 300, hours_en: 80, hours_bn: 80, facebook: 300, instagram: 300, youtube: 300, tiktok: 300, tagline_en: 80, tagline_bn: 80, about_en: 300, about_bn: 300 }

function ShopSection({ owner, onShopNamed }: { owner: boolean; onShopNamed: (name: string | null) => void }) {
  const shop = useLoad(() => get<Schemas["ShopSettings"]>("/admin/settings"), [])
  const saved = (now: Schemas["ShopSettings"]) => {
    onShopNamed(now.shop_name ?? null)
    shop.again()
  }
  // a group starts again only when its own saved values change, so saving one keeps typing in another
  const detailGroup = (group: Group, current: Schemas["ShopSettings"]) => (
    <DetailGroup key={group.title + JSON.stringify(group.boxes.map((box) => current[box.key] ?? ""))} group={group} current={current} owner={owner} onSaved={saved} />
  )
  const websiteBoxes = GROUPS.filter((group) => group.website).flatMap((group) => group.boxes)
  return (
    <>
      <PageHead title={t("Shop details")} icon={Store} sub={t("Who you are, as customers and couriers see it. Each group saves on its own.")} />
      <Problem text={shop.error} />
      {shop.data && <OnPaper shop={shop.data} />}
      {shop.data && GROUPS.filter((group) => !group.website).map((group) => detailGroup(group, shop.data!))}
      {shop.data && (
        <details className="more mb-3">
          <summary>
            {t("More shop details for the website")}
            <span className="soft"> · {t("{n} filled", { n: websiteBoxes.filter((box) => shop.data![box.key]).length })}</span>
          </summary>
          <p className="soft mt-2!">{t("Opening hours, social pages and a few lines about the shop. Empty boxes keep the website's own wording.")}</p>
          {GROUPS.filter((group) => group.website).map((group) => detailGroup(group, shop.data!))}
        </details>
      )}
    </>
  )
}

/** What the printouts carry now, so a missing detail is seen before an invoice goes out. */
function OnPaper({ shop }: { shop: Schemas["ShopSettings"] }) {
  const missing = [!shop.shop_name && "name", !shop.phone && "phone", !shop.address && "address"].filter(Boolean)
  return (
    <section className="card">
      <h2 className="m-0!">{t("On invoices and labels now")}</h2>
      <p className="soft mt-0.5! mb-3!">{t("The top of every invoice, and the sender's line on every delivery label.")}</p>
      <div className="rounded-[10px] border border-(--bd) bg-white p-4 text-black">
        <div className="text-[18px] font-extrabold">{shop.shop_name || <span className="text-[#999]">{t("No shop name")}</span>}</div>
        <div className="text-[12px] text-[#444]">{[shop.address, shop.phone, shop.email].filter(Boolean).join(" · ") || t("No address, phone or e-mail")}</div>
      </div>
      {missing.length > 0 && (
        <p className="mt-2.5! mb-0 font-medium text-(--warn)">
          {t("Missing: {what}. Couriers and customers need the phone and address; add them below.", { what: missing.map((m) => t(String(m))).join(", ") })}
        </p>
      )}
    </section>
  )
}

function DetailGroup({ group, current, owner, onSaved }: { group: Group; current: Schemas["ShopSettings"]; owner: boolean; onSaved: (now: Schemas["ShopSettings"]) => void }) {
  const start = Object.fromEntries(group.boxes.map((box) => [box.key, current[box.key] ?? ""])) as Record<Detail, string>
  const [typed, setTyped] = useState(start)
  const action = useAction(group.boxes.map((box) => box.key))
  const changed = group.boxes.filter((box) => (typed[box.key] ?? "").trim() !== start[box.key])
  const save = (event: FormEvent) => {
    event.preventDefault()
    action.run(async () => {
      // only what changed is sent; an empty box takes the detail away
      const body: Schemas["ShopChange"] = Object.fromEntries(changed.map((box) => [box.key, typed[box.key]!.trim() || null]))
      const now = await post<Schemas["ShopSettings"]>("/admin/settings", body)
      toast(t("{group} saved", { group: t(group.title) }))
      onSaved(now)
    })
  }
  return (
    <form className="card" onSubmit={save}>
      <h2 className="m-0!">{t(group.title)}</h2>
      <p className="soft mt-0.5! mb-4!">{t(group.shows)}</p>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {group.boxes.map((box) => {
          const props = {
            value: typed[box.key] ?? "",
            maxLength: LONGEST[box.key],
            disabled: !owner,
            lang: box.bangla ? "bn" : undefined,
            onChange: (e: { target: { value: string } }) => setTyped((now) => ({ ...now, [box.key]: e.target.value })),
            ...action.box(box.key),
          }
          return (
            <label key={box.key} className={cn("field", box.long && "sm:col-span-2")}>
              <span>{t(box.label)}</span>
              {box.long ? <textarea rows={3} {...props} /> : <input type={box.type === "url" ? "text" : (box.type ?? "text")} inputMode={box.type === "url" ? "url" : undefined} autoComplete="off" {...props} />}
              <FieldError of={action} name={box.key} />
              {box.hint && <small className="soft">{t(box.hint)}</small>}
            </label>
          )
        })}
      </div>
      <Problem text={action.error} />
      {owner && (
        <div className="row mb-0!">
          <button type="submit" disabled={action.busy || changed.length === 0}>
            {action.busy ? t("Saving…") : t("Save {group}", { group: t(group.title).toLowerCase() })}
          </button>
          {changed.length > 0 && !action.busy && (
            <span className="soft">
              {t.count(changed.length, "{n} change not saved", "{n} changes not saved")}
            </span>
          )}
        </div>
      )}
    </form>
  )
}

/** The shop's colour: on every screen of every member of staff. Picked from a few, or any colour; the owner's. */
function ShopColour({ owner }: { owner: boolean }) {
  const now = useLoad(() => get<Schemas["AdminColour"]>("/admin/colour"), [])
  const [chosen, setChosen] = useState<string | null>(null)
  const action = useAction(["colour"])
  const current = chosen ?? now.data?.colour ?? FIRST_COLOUR
  const pick = (colour: string) => {
    if (!owner || !rgb(colour)) return
    setChosen(colour)
    applyColour(colour)
    action.run(async () => {
      const saved = await saveColour(colour)
      setChosen(saved)
      toast(t("Colour saved: every screen of the shop uses it"))
    })
  }
  return (
    <Panel title={t("Your shop's colour")} sub={owner ? t("Buttons, links and the chosen tabs wear it, on every screen of everyone in the shop. Text is kept readable whatever you pick.") : t("The owner picks it.")}>
      <div role="radiogroup" aria-label={t("Your shop's colour")} className="ui-reset flex flex-wrap items-center gap-3">
        {COLOURS.map(([colour, name]) => (
          <button
            key={colour}
            type="button"
            role="radio"
            aria-checked={current === colour}
            aria-label={t(name)}
            title={t(name)}
            disabled={!owner || action.busy}
            onClick={() => pick(colour)}
            className={cn("grid h-11 w-11 place-items-center rounded-full border! border-(--bd2)! ring-offset-2 ring-offset-(--card)", current === colour && "ring-2 ring-(--tx)")}
            style={{ background: colour }}
          >
            {current === colour && <Check size={18} className="text-white" aria-hidden />}
          </button>
        ))}
        <label className="flex items-center gap-2 text-[13.5px]">
          <input type="color" aria-label={t("Another colour")} value={current} disabled={!owner || action.busy} onChange={(e) => setChosen(e.target.value)} onBlur={(e) => e.target.value !== now.data?.colour && pick(e.target.value)} className="h-11! w-14! cursor-pointer p-1!" />
          {t("Another colour")}
        </label>
      </div>
      <FieldError of={action} name="colour" />
      <Problem text={now.error || (action.problemAt("colour") ? "" : action.error)} />
    </Panel>
  )
}
