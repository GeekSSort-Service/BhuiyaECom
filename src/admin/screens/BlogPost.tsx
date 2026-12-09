// Writing one blog post (spec/08 §2.18), kept simple: the article is edited in place with a small toolbar. A draft saves
// itself a few seconds after typing stops; a published post is saved with the button (or Ctrl+S). Pasting from Google
// Docs or Word keeps headings, lists, links, bold and tables (cleaned here, and again by the server before it is kept);
// a picture can be pasted or dropped in. "Before you publish" is advice: it never stops publishing.
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent, type ReactNode } from "react"
import { Bold, Eye, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, Minus, Pilcrow, Quote, Unlink } from "lucide-react"
import { get, post, remove, upload, type Schemas } from "../api"
import { Badge, Drawer, PageHead, toast } from "../components/ui/kit"
import { articleFacts, blogChecks, dhakaInput, fromDhakaInput, otherLanguage, postState, readingMinutes, STATE_WORDS, tidyPasted, topics, type ArticleFacts } from "../logic/blog"
import { newKey } from "../logic/key"
import { words as wordsOf } from "../lang"
import { shrink } from "../logic/pictures"
import { latestOnly } from "../logic/saver"
import { Field, FieldError, Problem, Sure, useAction, useLoad } from "../ui"

const t = wordsOf("blog")

type Post = Schemas["BlogPost"]
type Typed = {
  title: string
  slug: string
  excerpt: string
  cover: string
  tags: string
  author: string
  lang: "en" | "bn"
  seoTitle: string
  seoDescription: string
}

const typedFrom = (p: Post): Typed => ({
  title: p.title,
  slug: p.slug,
  excerpt: p.excerpt ?? "",
  cover: p.cover_image ?? "",
  tags: p.tags.join(", "),
  author: p.author ?? "",
  lang: p.lang === "bn" ? "bn" : "en",
  seoTitle: p.seo_title ?? "",
  seoDescription: p.seo_description ?? "",
})

/** A toolbar button: works on the text where the cursor is. */
function Tool({ name, onUse, children }: { name: string; onUse: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="quiet blog-tool"
      title={name}
      aria-label={name}
      // keep the cursor in the article
      onMouseDown={(e) => e.preventDefault()}
      onClick={onUse}
    >
      {children}
    </button>
  )
}

const EMPTY: Typed = { title: "", slug: "", excerpt: "", cover: "", tags: "", author: "", lang: "en", seoTitle: "", seoDescription: "" }
/** An empty article starts with a paragraph, so the first line typed is one too. */
const START = "<p><br></p>"
/** A draft saves itself this long after the last change. */
const QUIET_MS = 3000
const NO_FACTS: ArticleFacts = { words: 0, headings: 0, longestParagraph: 0, pictures: 0, undescribed: 0 }

const escapeAttribute = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

/** "Saved just now", "Saved 3 min ago". */
function savedWords(at: Date, now: Date) {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000)
  return minutes < 1 ? t("Saved just now") : t.count(minutes, "Saved {n} min ago", "Saved {n} min ago")
}

export function BlogPost({ id }: { id: string | null }) {
  const found = useLoad(() => (id ? get<Schemas["BlogPostOne"]>(`/admin/blog-posts/${id}`) : Promise.resolve(null)), [id])
  const shop = useLoad(() => (id ? Promise.resolve(null) : get<Schemas["ShopSettings"]>("/admin/settings")), [id])
  if (id && !found.data) return found.error ? <Problem text={found.error} /> : <p>{t("Loading…")}</p>
  if (!id && !shop.data && !shop.error) return <p>{t("Loading…")}</p>
  // the editor starts once, from what was loaded; later loads only update the state shown
  return <Editor id={id} loaded={found.data?.post ?? null} shopName={shop.data?.shop_name ?? ""} reload={found.again} />
}

function Editor({ id, loaded, shopName, reload }: { id: string | null; loaded: Post | null; shopName: string; reload: () => void }) {
  // topics used on other posts, to pick from
  const used = useLoad(() => get<Schemas["BlogList"]>("/admin/blog-posts?limit=1"), [])
  const existing = loaded

  const [typed, setTyped] = useState<Typed>(() => (loaded ? typedFrom(loaded) : { ...EMPTY, author: shopName }))
  // a new post's address follows its title until the owner types one
  const [slugTyped, setSlugTyped] = useState(!!loaded)
  const [facts, setFacts] = useState<ArticleFacts>({ ...NO_FACTS, words: loaded?.words ?? 0 })
  const [text, setText] = useState("")
  const [dirty, setDirty] = useState(false)
  const [when, setWhen] = useState(() => (loaded?.published_at ? dhakaInput(loaded.published_at) : ""))
  const [key] = useState(newKey)
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [previewing, setPreviewing] = useState(false)
  const [dragging, setDragging] = useState<"cover" | "article" | null>(null)
  const article = useRef<HTMLDivElement>(null)
  // the post made by the first automatic save of a new one: the screen stays as it is, the address is updated
  const made = useRef<string | null>(null)
  // every change counts up: a save only clears "unsaved" when nothing was typed while it was on its way
  const version = useRef(0)
  // every box of the post is on the screen; the text itself is refused with the whole message
  const action = useAction(["title", "excerpt", "cover_image", "published_at", "tags", "lang", "author", "slug", "seo_title", "seo_description"])
  const { busy, error, run } = action

  // the article as saved; Enter makes a new paragraph (not a <div>)
  useEffect(() => {
    if (article.current) {
      article.current.innerHTML = loaded?.content || START
      setFacts(articleFacts(article.current))
      setText(article.current.innerText)
    }
    document.execCommand("defaultParagraphSeparator", false, "p")
    // only when the editor opens: later loads must not move the cursor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // leaving with unsaved text asks first
  useEffect(() => {
    if (!dirty) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", ask)
    return () => window.removeEventListener("beforeunload", ask)
  }, [dirty])

  // "Saved 2 min ago" moves on by itself
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(tick)
  }, [])

  const state = existing ? postState(existing.status, existing.published_at) : "draft"
  const postId = () => id ?? made.current

  const changed = () => {
    version.current += 1
    setDirty(true)
  }
  const set = (name: keyof Typed) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setTyped((t) => ({ ...t, [name]: e.target.value }))
    if (name === "slug") setSlugTyped(true)
    changed()
  }

  /** What is on the screen, as the server takes it. */
  const bodyNow = () => ({
    title: typed.title.trim() || "Untitled post",
    excerpt: typed.excerpt.trim() || null,
    content: article.current?.innerHTML ?? "",
    cover_image: typed.cover || null,
    tags: topics(typed.tags),
    author: typed.author.trim() || null,
    lang: typed.lang,
    seo_title: typed.seoTitle.trim() || null,
    seo_description: typed.seoDescription.trim() || null,
  })
  // an empty address asks the server to make it from the title
  const slugNow = () => (slugTyped ? typed.slug.trim() : "")

  /** Saves a body; gives back the post as the server now has it. */
  const send = async (body: ReturnType<typeof bodyNow> & { status?: string; published_at?: string | null }) => {
    const known = postId()
    if (!known) {
      const first = await post<Schemas["BlogPostAdded"]>("/admin/blog-posts", { ...body, key, ...(slugNow() && { slug: slugNow() }) } satisfies Schemas["NewBlogPost"])
      made.current = first.post.id
      // a repeat of a save whose answer was lost: the post is there, bring it up to what is on the screen
      if (!first.created) return (await post<Schemas["BlogPostOne"]>(`/admin/blog-posts/${first.post.id}`, { ...body, slug: slugNow() } satisfies Schemas["BlogPostChange"])).post
      return first.post
    }
    return (await post<Schemas["BlogPostOne"]>(`/admin/blog-posts/${known}`, { ...body, slug: slugNow() } satisfies Schemas["BlogPostChange"])).post
  }

  const afterSave = (saved: Post, at: number) => {
    setTyped((t) => ({ ...t, slug: saved.slug }))
    setWhen(saved.published_at ? dhakaInput(saved.published_at) : "")
    if (version.current === at) setDirty(false)
    setSavedAt(new Date())
    setNow(new Date())
  }

  // the automatic save of a draft: quiet, one at a time, only the newest waiting
  const autosaver = useRef<ReturnType<typeof latestOnly> | null>(null)
  const latest = useRef({ send, afterSave })
  latest.current = { send, afterSave }
  if (!autosaver.current) {
    autosaver.current = latestOnly(
      async (value) => {
        const { body, at } = JSON.parse(value) as { body: ReturnType<typeof bodyNow>; at: number }
        setSaving(true)
        try {
          const saved = await latest.current.send(body)
          if (!id && made.current) history.replaceState(null, "", `#/blog/${made.current}`)
          latest.current.afterSave(saved, at)
        } finally {
          setSaving(false)
        }
      },
      () => toast(t("Could not save"), true),
    )
  }
  const canAutosave = state === "draft" && (typed.title.trim() !== "" || facts.words > 0)
  useEffect(() => {
    if (!dirty || !canAutosave) return
    const timer = setTimeout(() => autosaver.current?.(JSON.stringify({ body: bodyNow(), at: version.current })), QUIET_MS)
    return () => clearTimeout(timer)
    // waits for typing to stop: every change starts the wait again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, facts, text, dirty, canAutosave])

  /** Saves what is on the screen now; `publish` changes whether and when it is on the website. */
  const save = (publish?: { status: "draft" | "published"; published_at?: string | null }, done?: string) =>
    run(async () => {
      const at = version.current
      const saved = await send({ ...bodyNow(), ...publish })
      afterSave(saved, at)
      toast(done ?? (state === "draft" ? t("Draft saved") : t("Saved")))
      if (!id) {
        // a new post now has its own page: open it there
        location.replace(`#/blog/${saved.id}`)
        window.dispatchEvent(new HashChangeEvent("hashchange"))
        return
      }
      reload()
    })

  // Ctrl+S or Cmd+S saves
  const latestSave = useRef(save)
  latestSave.current = save
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault()
        latestSave.current()
      }
    }
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  }, [])

  const edited = () => {
    if (article.current) {
      setFacts(articleFacts(article.current))
      setText(article.current.innerText)
    }
    changed()
  }
  const command = (name: string, value?: string) => {
    article.current?.focus()
    document.execCommand(name, false, value)
    edited()
  }
  const link = () => {
    const address = window.prompt(t("Link to (https://…, or /products/… for a product)"))
    if (address === null) return
    if (address.trim()) command("createLink", address.trim())
    else command("unlink")
  }

  /** Where the cursor is in the article, kept while a picture uploads. */
  const cursorNow = (): Range | null => {
    const chosen = window.getSelection()
    const range = chosen && chosen.rangeCount > 0 ? chosen.getRangeAt(0) : null
    return range && article.current?.contains(range.startContainer) ? range.cloneRange() : null
  }
  const putCursor = (range: Range | null) => {
    article.current?.focus()
    const chosen = window.getSelection()
    if (!chosen || !article.current) return
    chosen.removeAllRanges()
    if (range) chosen.addRange(range)
    else {
      // at the end of the article
      const end = document.createRange()
      end.selectNodeContents(article.current)
      end.collapse(false)
      chosen.addRange(end)
    }
  }

  /** Uploads a picture and puts it where the cursor was, asking for a few words that describe it. */
  const pictureIn = (file: File, at: Range | null) =>
    run(async () => {
      const sent = await upload(await shrink(file))
      const about = window.prompt(t("Describe the picture in a few words (for Google and blind readers)"), "") ?? ""
      putCursor(at)
      document.execCommand("insertHTML", false, `<img src="${escapeAttribute(sent.url)}" alt="${escapeAttribute(about.trim())}">`)
      edited()
    })
  const coverFrom = (file: File) =>
    run(async () => {
      const sent = await upload(await shrink(file))
      setTyped((t) => ({ ...t, cover: sent.url }))
      changed()
    })
  const picked = (into: "article" | "cover") => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    if (into === "cover") void coverFrom(file)
    else void pictureIn(file, cursorNow())
  }
  const pictureOf = (list: FileList | null | undefined) => [...(list ?? [])].find((f) => f.type.startsWith("image/"))

  const dropped = (into: "article" | "cover") => (e: DragEvent<HTMLElement>) => {
    setDragging(null)
    const file = pictureOf(e.dataTransfer.files)
    if (!file) return
    e.preventDefault()
    if (into === "cover") return void coverFrom(file)
    // the cursor goes where the picture was let go
    const at = document.caretRangeFromPoint?.(e.clientX, e.clientY) ?? null
    void pictureIn(file, at && article.current?.contains(at.startContainer) ? at : null)
  }
  const over = (into: "article" | "cover") => (e: DragEvent<HTMLElement>) => {
    if (![...e.dataTransfer.items].some((i) => i.kind === "file")) return
    e.preventDefault()
    setDragging(into)
  }

  const pasted = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault()
    const html = e.clipboardData.getData("text/html")
    const tidy = html ? tidyPasted(html) : null
    if (tidy && tidy.html) {
      document.execCommand("insertHTML", false, tidy.html)
      edited()
      if (tidy.headings > 0) toast(t.count(tidy.headings, "{n} bold line made into a heading", "{n} bold lines made into headings"))
      if (tidy.pictures > 0) toast(t("Pictures were not copied: drop or paste each picture by itself"))
      return
    }
    // a screenshot or a copied picture
    const file = pictureOf(e.clipboardData.files)
    if (file) return void pictureIn(file, cursorNow())
    document.execCommand("insertText", false, e.clipboardData.getData("text/plain"))
    edited()
  }

  /** Asks for the missing words of each picture. */
  const describe = () => {
    for (const img of article.current?.querySelectorAll("img") ?? []) {
      if ((img.getAttribute("alt") ?? "").trim()) continue
      const about = window.prompt(t("Describe the picture in a few words (for Google and blind readers)"), "")
      if (about === null) break
      img.setAttribute("alt", about.trim())
    }
    edited()
  }

  const scheduledAt = fromDhakaInput(when)
  const later = scheduledAt !== null && new Date(scheduledAt) > new Date()
  const checks = blogChecks({ title: typed.title, excerpt: typed.excerpt, cover: typed.cover, tags: topics(typed.tags).length, lang: typed.lang, text }, facts)
  const ready = checks.filter((c) => c.ok).length
  const wrongLanguage = otherLanguage(text, typed.lang)
  const savedState = saving ? t("Saving…") : dirty ? (canAutosave ? t("Saving soon…") : t("Unsaved changes")) : savedAt ? savedWords(savedAt, now) : postId() ? t("Saved") : t("Not saved yet")

  return (
    <div className="blog-editor">
      <p>
        <a href="#/blog" onClick={(e) => dirty && !window.confirm(t("Leave without saving your changes?")) && e.preventDefault()}>
          ← {t("Blog")}
        </a>
      </p>
      <PageHead inner title={id ? t("Edit post") : t("New post")} sub={savedState}>
        <Badge tone={state === "live" ? "good" : state === "scheduled" ? "warn" : "plain"}>{t(STATE_WORDS[state])}</Badge>
        <button type="button" className="quiet" onClick={() => setPreviewing(true)}>
          <Eye size={16} aria-hidden /> {t("Preview")}
        </button>
        <button type="button" disabled={busy} onClick={() => save()}>
          {state === "draft" ? t("Save draft") : t("Save changes")}
        </button>
      </PageHead>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0">
          <Field label={t("Title")}>
            <input className="blog-title" maxLength={200} placeholder={t("Post title")} value={typed.title} onChange={set("title")} {...action.box("title")} />
            <FieldError of={action} name="title" />
          </Field>
          <Field label={t("Short description · {n} characters · 80 to 200 reads best on the blog list", { n: typed.excerpt.length })}>
            <textarea rows={2} maxLength={500} value={typed.excerpt} onChange={set("excerpt")} {...action.box("excerpt")} />
            <FieldError of={action} name="excerpt" />
          </Field>
          <div className={`blog-cover ${dragging === "cover" ? "blog-drop" : ""}`} onDragOver={over("cover")} onDragLeave={() => setDragging(null)} onDrop={dropped("cover")}>
            {typed.cover ? (
              <figure className="m-0 flex items-center gap-3">
                <img src={typed.cover} alt="" />
                <span className="grid gap-2">
                  <label className="button quiet">
                    {t("Change the cover picture")}
                    <input type="file" accept="image/*" className="sr-only" onChange={picked("cover")} />
                  </label>
                  <button type="button" className="quiet" onClick={() => (setTyped({ ...typed, cover: "" }), changed())}>
                    {t("Remove")}
                  </button>
                </span>
              </figure>
            ) : (
              <label className="blog-cover-empty" {...action.box("cover_image")}>
                <ImagePlus size={20} aria-hidden />
                {t("Add a cover picture: tap, or drop one here")}
                <input type="file" accept="image/*" className="sr-only" onChange={picked("cover")} />
              </label>
            )}
            <FieldError of={action} name="cover_image" />
          </div>

          {wrongLanguage && (
            <p className="note flex flex-wrap items-center gap-2">
              {wrongLanguage === "bn" ? t("This looks like Bangla, but the language is English.") : t("This looks like English, but the language is Bangla.")}
              <button type="button" className="quiet" onClick={() => (setTyped({ ...typed, lang: wrongLanguage }), changed())}>
                {wrongLanguage === "bn" ? t("Switch to Bangla") : t("Switch to English")}
              </button>
            </p>
          )}

          <div className={`card blog-article-card ${dragging === "article" ? "blog-drop" : ""}`}>
            <div className="blog-toolbar" role="toolbar" aria-label={t("Text style")}>
              <Tool name={t("Normal text")} onUse={() => command("formatBlock", "<p>")}>
                <Pilcrow size={16} aria-hidden />
              </Tool>
              <Tool name={t("Heading")} onUse={() => command("formatBlock", "<h2>")}>
                <Heading2 size={16} aria-hidden />
              </Tool>
              <Tool name={t("Sub-heading")} onUse={() => command("formatBlock", "<h3>")}>
                <Heading3 size={16} aria-hidden />
              </Tool>
              <Tool name={t("Bold (Ctrl+B)")} onUse={() => command("bold")}>
                <Bold size={16} aria-hidden />
              </Tool>
              <Tool name={t("Italic (Ctrl+I)")} onUse={() => command("italic")}>
                <Italic size={16} aria-hidden />
              </Tool>
              <Tool name={t("Link")} onUse={link}>
                <Link2 size={16} aria-hidden />
              </Tool>
              <Tool name={t("Remove link")} onUse={() => command("unlink")}>
                <Unlink size={16} aria-hidden />
              </Tool>
              <Tool name={t("List")} onUse={() => command("insertUnorderedList")}>
                <List size={16} aria-hidden />
              </Tool>
              <Tool name={t("Numbered list")} onUse={() => command("insertOrderedList")}>
                <ListOrdered size={16} aria-hidden />
              </Tool>
              <Tool name={t("Quote")} onUse={() => command("formatBlock", "<blockquote>")}>
                <Quote size={16} aria-hidden />
              </Tool>
              <Tool name={t("Divider")} onUse={() => command("insertHorizontalRule")}>
                <Minus size={16} aria-hidden />
              </Tool>
              <label className="button quiet blog-tool" title={t("Picture")} onMouseDown={(e) => e.preventDefault()}>
                <ImagePlus size={16} aria-hidden />
                <span className="sr-only">{t("Add a picture")}</span>
                <input type="file" accept="image/*" className="sr-only" onChange={picked("article")} />
              </label>
            </div>
            <div
              ref={article}
              className="blog-article"
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label={t("The article")}
              data-placeholder={t("Write the article, or paste it from Google Docs or Word…")}
              onInput={edited}
              onPaste={pasted}
              onDragOver={over("article")}
              onDragLeave={() => setDragging(null)}
              onDrop={dropped("article")}
            />
          </div>
          <p className="soft">{t("{n} words · about {m} min read", { n: facts.words, m: readingMinutes(facts.words) })}</p>
        </section>

        <aside className="min-w-0">
          <fieldset>
            <legend>{t("On the website")}</legend>
            {state === "draft" ? (
              <>
                <Field label={t("When should it go out? Leave empty for now (Bangladesh time)")}>
                  <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} {...action.box("published_at")} />
                  <FieldError of={action} name="published_at" />
                </Field>
                <button
                  type="button"
                  className="w-full"
                  disabled={busy || (when !== "" && scheduledAt === null)}
                  onClick={() => save({ status: "published", published_at: later ? scheduledAt : null }, later ? t("Post scheduled") : t("Post published"))}
                >
                  {later ? t("Schedule post") : t("Publish now")} · {t("{n} of {m} ready", { n: ready, m: checks.length })}
                </button>
              </>
            ) : (
              <>
                <Field label={state === "scheduled" ? t("Goes out on (Bangladesh time)") : t("Published on (Bangladesh time)")}>
                  <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} {...action.box("published_at")} />
                  <FieldError of={action} name="published_at" />
                </Field>
                <div className="row">
                  <button type="button" className="quiet" disabled={busy || scheduledAt === null} onClick={() => save({ status: "published", published_at: scheduledAt }, t("Date saved"))}>
                    {t("Save date")}
                  </button>
                  <button type="button" className="quiet" disabled={busy} onClick={() => save({ status: "draft" }, t("Post taken off the blog"))}>
                    {t("Unpublish")}
                  </button>
                </div>
              </>
            )}
            <details className="blog-checks">
              <summary>
                {t("Before you publish")} · {t("{n} of {m} ready", { n: ready, m: checks.length })}
              </summary>
              <ul>
                {checks.map((check) => (
                  <li key={check.key} className={check.ok ? "ok" : ""}>
                    <span aria-hidden>{check.ok ? "✓" : "○"}</span> <strong>{t(check.label)}</strong>
                    {!check.ok && <span className="block text-[12.5px] text-(--tx3)">{t(check.hint)}</span>}
                    {check.key === "pictures" && !check.ok && (
                      <button type="button" className="quiet mt-1" onClick={describe}>
                        {t("Describe the pictures")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="soft m-0!">{t("These are suggestions: you can publish at any time.")}</p>
            </details>
          </fieldset>

          <fieldset>
            <legend>{t("Post details")}</legend>
            <Field label={t("Topics, separated by commas")}>
              <input value={typed.tags} onChange={set("tags")} placeholder="skin, winter" {...action.box("tags")} />
              <FieldError of={action} name="tags" />
            </Field>
            {(() => {
              const chosen = topics(typed.tags)
              const offer = (used.data?.tags ?? []).filter((t) => !chosen.includes(t)).slice(0, 8)
              return offer.length > 0 ? (
                <div className="row">
                  {offer.map((tag) => (
                    <button key={tag} type="button" className="quiet chip" onClick={() => (setTyped({ ...typed, tags: [...chosen, tag].join(", ") }), changed())}>
                      + {tag}
                    </button>
                  ))}
                </div>
              ) : null
            })()}
            <Field label={t("Language")}>
              <select value={typed.lang} onChange={set("lang")} {...action.box("lang")}>
                <option value="en">{t("English")}</option>
                <option value="bn">{t("Bangla")}</option>
              </select>
              <FieldError of={action} name="lang" />
            </Field>
            <Field label={t("Written by")}>
              <input maxLength={100} value={typed.author} onChange={set("author")} {...action.box("author")} />
              <FieldError of={action} name="author" />
            </Field>
          </fieldset>

          <details className="card blog-more" open={!!action.error && /slug|seo/.test(action.error)}>
            <summary>{t("More options")}</summary>
            <Field label={t("Web address: /blog/…")}>
              <input maxLength={90} value={typed.slug} onChange={set("slug")} placeholder={t("made from the title")} {...action.box("slug")} />
              <FieldError of={action} name="slug" />
            </Field>
            {existing && state !== "draft" && typed.slug !== existing.slug && <p className="note">{t("Changing the address breaks links people have shared.")}</p>}
            <Field label={t("Title on Google · {n} of 60", { n: typed.seoTitle.length })}>
              <input maxLength={120} value={typed.seoTitle} onChange={set("seoTitle")} placeholder={typed.title} {...action.box("seo_title")} />
              <FieldError of={action} name="seo_title" />
            </Field>
            <Field label={t("Description on Google · {n} of 160", { n: typed.seoDescription.length })}>
              <textarea rows={3} maxLength={300} value={typed.seoDescription} onChange={set("seoDescription")} placeholder={typed.excerpt} {...action.box("seo_description")} />
              <FieldError of={action} name="seo_description" />
            </Field>
            {postId() && (
              <Sure
                label={t("Delete post")}
                ask={t("Tap again: this can't be undone")}
                disabled={busy}
                onYes={() =>
                  run(async () => {
                    await remove(`/admin/blog-posts/${postId()}`)
                    setDirty(false)
                    toast(t("Post deleted"))
                    location.hash = "#/blog"
                  })
                }
              />
            )}
          </details>

          <Problem text={error} />
        </aside>
      </div>
      {previewing && <Preview typed={typed} html={article.current?.innerHTML ?? ""} onClose={() => setPreviewing(false)} />}
    </div>
  )
}

/** The post as a reader sees it on the website. */
function Preview({ typed, html, onClose }: { typed: Typed; html: string; onClose: () => void }) {
  const tags = topics(typed.tags).slice(0, 3)
  return (
    <Drawer wide title={t("Preview")} sub={t("As readers see it on the website")} onClose={onClose}>
      <article className="blog-reader" lang={typed.lang}>
        {tags.length > 0 && <p className="blog-reader-tags">{tags.join(" · ")}</p>}
        <h1>{typed.title.trim() || t("Untitled post")}</h1>
        {typed.excerpt.trim() && <p className="blog-reader-excerpt">{typed.excerpt.trim()}</p>}
        {typed.author.trim() && <p className="soft">{t("By {name}", { name: typed.author.trim() })}</p>}
        {typed.cover && <img className="blog-reader-cover" src={typed.cover} alt="" />}
        {/* the editor's own text, already cleaned when it was pasted; the server cleans it again when it is kept */}
        <div className="blog-article" dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    </Drawer>
  )
}
