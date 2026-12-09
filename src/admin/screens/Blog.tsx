// The blog's posts (spec/08 §2.17): all, published or drafts, newest first; a row opens the post.
import { useState } from "react"
import { FileCheck2, FilePen, Newspaper, Plus } from "lucide-react"
import { get, type Schemas } from "../api"
import { Badge, Loading, Nothing, PageHead, Pager, Search, StatTabs, useKey } from "../components/ui/kit"
import { postState, STATE_WORDS } from "../logic/blog"
import { when, words } from "../lang"
import { Problem, useLoad } from "../ui"

const t = words("blog")
const dayShown = (at: string) => when(at, { day: "numeric", month: "short", year: "numeric" })

const PAGE = 20
type Filter = "all" | "published" | "draft"

function Row({ post }: { post: Schemas["BlogPost"] }) {
  const state = postState(post.status, post.published_at)
  return (
    <a className="trow blog-grid" href={`#/blog/${post.id}`}>
      {post.cover_image ? <img className="thumb" src={post.cover_image} alt="" /> : <span className="thumb nophoto">{t("No cover")}</span>}
      <span className="min-w-0">
        <strong className="block truncate">{post.title}</strong>
        <span className="block truncate text-[13px] text-(--tx3)">
          {post.lang === "bn" ? t("Bangla") : t("English")}
          <span className="only-narrow">
            {" · "}
            {t(STATE_WORDS[state])}
            {post.published_at && state !== "draft" && ` · ${dayShown(post.published_at)}`}
          </span>
        </span>
      </span>
      <span className="only-wide">
        <Badge tone={state === "live" ? "good" : state === "scheduled" ? "warn" : "plain"}>{t(STATE_WORDS[state])}</Badge>
      </span>
      <span className="only-wide num text-(--tx2)">{post.published_at && state !== "draft" ? dayShown(post.published_at) : "—"}</span>
      <span className="only-wide num text-(--tx3)">{dayShown(post.updated_at)}</span>
    </a>
  )
}

export function Blog() {
  const [filter, setFilter] = useState<Filter>("all")
  const [search, setSearch] = useState("")
  const [offset, setOffset] = useState(0)
  useKey("F2", () => (location.hash = "#/blog/new"))
  const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
  if (search) query.set("q", search)
  if (filter !== "all") query.set("status", filter)
  const { data, error } = useLoad(() => get<Schemas["BlogList"]>(`/admin/blog-posts?${query}`), [filter, search, offset])

  const choose = (next: Filter) => {
    setFilter(next)
    setOffset(0)
  }

  return (
    <>
      <PageHead title={t("Blog")} icon={Newspaper} sub={t("Write articles for the shop. Published posts appear on the website at /blog.")}>
        <a className="button" href="#/blog/new">
          <Plus size={16} aria-hidden /> {t("New post")}
        </a>
      </PageHead>
      {data && (
        <StatTabs
          label={t("Which posts")}
          value={filter}
          onChange={choose}
          items={[
            { key: "all", label: t("All posts"), count: data.counts.all, hint: t("drafts and published"), icon: Newspaper, tone: "plain" },
            { key: "published", label: t("Published"), count: data.counts.published, hint: t("on the website or scheduled"), icon: FileCheck2, tone: "good" },
            { key: "draft", label: t("Drafts"), count: data.counts.drafts, hint: t("only you see them"), icon: FilePen, tone: "warn" },
          ]}
        />
      )}
      <div className="row">
        <Search
          label={t("Search titles")}
          onSearch={(words) => {
            setOffset(0)
            setSearch(words)
          }}
        />
      </div>
      <Problem text={error} />
      {!data && !error && <Loading />}
      {data && data.posts.length === 0 && (
        <Nothing icon={Newspaper} title={search || filter !== "all" ? t("No posts match") : t("No posts yet")}>
          {!search && filter === "all" && <a href="#/blog/new">{t("Write a post")}</a>}
        </Nothing>
      )}
      {!!data?.posts.length && (
        <div className="card table-card enter">
          <div className="thead blog-grid" aria-hidden>
            <span />
            <span>{t("Post")}</span>
            <span>{t("Status")}</span>
            <span className="num">{t("Published")}</span>
            <span className="num">{t("Changed")}</span>
          </div>
          {data.posts.map((post) => (
            <Row key={post.id} post={post} />
          ))}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
    </>
  )
}
