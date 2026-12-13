// An owner-written page as long text: the title, the date it last changed, then the body at a readable line length.
// Pure: the page is fetched in the route (src/app/(shop)/pages/[slug]), so stories and tests pass one in.
import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"
import { formatDay } from "@/shop/order/time"
import type { OwnerPage } from "./pages"

type Props = { page: OwnerPage; timeZone: string }

// The body is the owner's blog post as HTML. The server has already cleaned it to an allow-list (p, h2-h4, lists, a with http/https/mailto
// links and rel="noopener noreferrer", img, table parts...: no script, no event attributes, no styles), which its spec says the shop
// "may show as it is". Turning that HTML into React elements ourselves would need a parser and an allow-list of our own, a second copy of
// the server's, and the text view it replaces cannot show a heading, a list or a link at all. So it is rendered with
// dangerouslySetInnerHTML, and only from `page.html`, which only findPage (the server's answer) fills. Never pass it anything else.
export function OwnerPageView({ page, timeZone }: Props) {
  return (
    <article className="owner-page">
      <header>
        <PageTitle>{page.title}</PageTitle>
        {page.updatedAt && (
          <p className="owner-page-updated">
            {t("ownerPage.updated")} <time dateTime={page.updatedAt}>{formatDay(page.updatedAt, timeZone)}</time>
          </p>
        )}
      </header>
      <div className="owner-page-body" dangerouslySetInnerHTML={{ __html: page.html }} />
    </article>
  )
}
