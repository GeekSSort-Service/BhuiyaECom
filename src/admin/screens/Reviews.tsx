// Buyers' reviews (spec/08 §2.20): new ones wait here until the owner publishes them. The words, stars and photos are
// the buyer's and cannot be changed; the owner publishes, hides or writes a public reply.

import { Check, Clock, EyeOff, Inbox, MessageSquareReply, Star } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, post, type Schemas } from "../api"
import { Badge, Drawer, Loading, Nothing, PageHead, Pager, Search, StatTabs, toast } from "../components/ui/kit"
import { num, when, words as wordsOf } from "../lang"
import { Field, Problem, useAction, useLoad } from "../ui"

const t = wordsOf("reviews")

const PAGE = 20
type Review = Schemas["Review"]
type Tab = "pending" | "published" | "hidden" | "all"

const day = (at: string) => when(at, { day: "numeric", month: "short", year: "numeric" })
const TONE = { pending: "warn", published: "good", hidden: "plain" } as const
const WORD = { pending: "Waiting", published: "Published", hidden: "Hidden" } as const

function Stars({ rating }: { rating: number }) {
  return (
    <span className="review-stars" role="img" aria-label={t("{rating} of 5 stars", { rating })}>
      {"★".repeat(rating)}
      <span className="text-(--bd2)">{"★".repeat(5 - rating)}</span>
    </span>
  )
}

export function Reviews() {
  const [tab, setTab] = useState<Tab>("pending")
  const [words, setWords] = useState("")
  const [rating, setRating] = useState("")
  const [offset, setOffset] = useState(0)
  const [replying, setReplying] = useState<Review | null>(null)
  const query = new URLSearchParams({ status: tab, limit: String(PAGE), offset: String(offset) })
  if (words) query.set("q", words)
  if (rating) query.set("rating", rating)
  const { data, error, again } = useLoad(() => get<Schemas["Reviews"]>(`/admin/reviews?${query}`), [tab, words, rating, offset])
  const action = useAction()

  const change = (review: Review, body: { status?: string; reply?: string }, done: string) =>
    action.run(async () => {
      await post(`/admin/reviews/${review.id}`, body)
      toast(done)
      again()
    })

  const counts = data?.counts
  return (
    <>
      <PageHead title={t("Reviews")} icon={Star} sub={t("New reviews wait here until you publish them. The buyer's words can't be changed: publish, hide or reply.")} />
      <StatTabs<Tab>
        label={t("Reviews by state")}
        value={tab}
        onChange={(key) => (setTab(key), setOffset(0))}
        items={[
          { key: "pending", label: t("Waiting"), count: counts?.pending ?? "…", hint: t("not on the website yet"), icon: Clock, tone: counts?.pending ? "warn" : "good" },
          { key: "published", label: t("Published"), count: counts?.published ?? "…", hint: t("shown under the product"), icon: Check, tone: "good" },
          { key: "hidden", label: t("Hidden"), count: counts?.hidden ?? "…", hint: t("kept, not shown"), icon: EyeOff, tone: "plain" },
          { key: "all", label: t("All"), count: counts?.all ?? "…", hint: t("every review"), icon: Inbox, tone: "plain" },
        ]}
      />
      <div className="row">
        <Search label={t("Search name or words")} onSearch={(value) => (setWords(value), setOffset(0))} />
        <select aria-label={t("Stars")} value={rating} onChange={(e) => (setRating(e.target.value), setOffset(0))} className="w-auto!">
          <option value="">{t("Any stars")}</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {t.count(n, "{n} star", "{n} stars")}
            </option>
          ))}
        </select>
      </div>
      <Problem text={error || action.error} />
      {!data && !error && <Loading />}
      {data && data.reviews.length === 0 && (
        <Nothing icon={Star} title={tab === "pending" && !words && !rating ? t("No reviews are waiting") : t("No review matches")}>
          {tab === "pending" && t("New reviews from the website show up here for approval.")}
        </Nothing>
      )}
      {!!data?.reviews.length && (
        <div className="card table-card ui-reset enter">
          <div className="thead reviews-grid" aria-hidden>
            <span>{t("Product")}</span>
            <span>{t("Review")}</span>
            <span>{t("Buyer")}</span>
            <span className="num">{t("Helpful")}</span>
            <span>{t("State")}</span>
            <span className="num">{t("Change")}</span>
          </div>
          {data.reviews.map((review) => (
            <div key={review.id} data-review={review.id} className="trow reviews-grid">
              <a href={`#/products/${review.product.id}`} className="flex min-w-0 items-center gap-3 text-inherit no-underline">
                {review.product.thumbnail ? <img src={review.product.thumbnail} alt="" className="thumb" /> : <span className="nophoto thumb">{t("No photo")}</span>}
                <span className="only-wide truncate font-medium">{review.product.title}</span>
              </a>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Stars rating={review.rating} />
                  {review.title && <strong className="truncate">{review.title}</strong>}
                  <span className="only-narrow">
                    <Badge tone={TONE[review.status as keyof typeof TONE]}>{t(WORD[review.status as keyof typeof WORD])}</Badge>
                  </span>
                </div>
                <p className="review-body">{review.body}</p>
                {review.images.length > 0 && (
                  <div className="mt-1.5 flex gap-1.5">
                    {review.images.map((url) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer" aria-label={t("Open the buyer's photo")}>
                        <img src={url} alt="" className="h-12 w-12 rounded-[8px] object-cover" />
                      </a>
                    ))}
                  </div>
                )}
                {review.reply && (
                  <p className="review-reply">
                    <strong>{t("You replied:")}</strong> {review.reply}
                  </p>
                )}
                <div className="only-narrow text-[12.5px] text-(--tx3)">
                  {review.product.title} · {review.name} · {review.phone} · {day(review.created_at)}
                </div>
              </div>
              <div className="only-wide min-w-0">
                <span className="block truncate font-medium">{review.name}</span>
                <span className="block text-[12.5px] text-(--tx3) tabular-nums">
                  {review.phone} · {day(review.created_at)}
                </span>
                {review.verified && <span className="block text-[12px] text-(--good)">{t("Verified buyer")}</span>}
              </div>
              <span className="only-wide num">{num(review.helpful)}</span>
              <span className="only-wide">
                <Badge tone={TONE[review.status as keyof typeof TONE]}>{t(WORD[review.status as keyof typeof WORD])}</Badge>
              </span>
              <div className="review-actions">
                {review.status !== "published" && (
                  <button type="button" disabled={action.busy} onClick={() => change(review, { status: "published" }, t("Published"))}>
                    <Check size={15} aria-hidden /> {t("Publish")}
                  </button>
                )}
                {review.status !== "hidden" && (
                  <button type="button" className="quiet" disabled={action.busy} onClick={() => change(review, { status: "hidden" }, t("Hidden"))}>
                    <EyeOff size={15} aria-hidden /> {t("Hide")}
                  </button>
                )}
                <button type="button" className="quiet" onClick={() => setReplying(review)}>
                  <MessageSquareReply size={15} aria-hidden /> {review.reply ? t("Edit reply") : t("Reply")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
      {replying && (
        <Reply
          key={replying.id}
          review={replying}
          onClose={() => setReplying(null)}
          onSaved={() => {
            setReplying(null)
            again()
          }}
        />
      )}
    </>
  )
}

function Reply({ review, onClose, onSaved }: { review: Review; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(review.reply ?? "")
  const action = useAction()
  const save = (reply: string) =>
    action.run(async () => {
      await post(`/admin/reviews/${review.id}`, { reply })
      toast(reply ? t("Reply saved") : t("Reply taken away"))
      onSaved()
    })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save(text.trim())
  }
  return (
    <Drawer title={review.reply ? t("Edit the reply") : t("Reply to this review")} sub={t("{name} on {product}", { name: review.name, product: review.product.title })} onClose={onClose}>
      <div className="mb-3">
        <Stars rating={review.rating} />
        {review.title && <strong className="ml-2">{review.title}</strong>}
        <p className="review-body">{review.body}</p>
      </div>
      <form onSubmit={submit}>
        <Field label={t("Public reply shown under the review")}>
          <textarea rows={5} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </Field>
        <div className="soft text-right tabular-nums">{t("{n} / 1000", { n: text.trim().length })}</div>
        <Problem text={action.error} />
        <div className="row">
          <button type="submit" disabled={action.busy || !text.trim()}>
            {t("Save reply")}
          </button>
          {review.reply && (
            <button type="button" className="quiet" disabled={action.busy} onClick={() => save("")}>
              {t("Take the reply away")}
            </button>
          )}
          <button type="button" className="quiet" onClick={onClose}>
            {t("Cancel")}
          </button>
        </div>
      </form>
    </Drawer>
  )
}
