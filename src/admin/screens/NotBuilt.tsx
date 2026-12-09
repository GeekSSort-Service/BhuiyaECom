// A menu link whose screen is still to be built. It says so plainly and shows no figures.

import { Hammer } from "lucide-react"
import { PageHead } from "../components/ui/kit"
import { words } from "../lang"
import type { Page } from "../logic/menu"

const t = words("notbuilt")

export function NotBuilt({ page }: { page: Page | null }) {
  if (!page?.soon) {
    return (
      <>
        <PageHead title={t("Page not found")} />
        <p>
          <a href="#/dashboard">{t("Go to the dashboard")}</a>
        </p>
      </>
    )
  }
  return (
    <>
      <PageHead title={t(page.label)} />
      <div className="card py-8! text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-[14px] bg-(--acc2) text-(--acc)">
          <Hammer size={22} aria-hidden />
        </span>
        <p className="mb-1! text-[16px] font-semibold">{t("Not built yet")}</p>
        <p className="mx-auto max-w-[440px] text-(--tx2)">{t(page.soon.will)}</p>
        <p className="soft">
          {t("Planned in pass {pass}.", { pass: page.soon.pass })}{page.soon.needs && ` ${t("It needs {needs}.", { needs: t(page.soon.needs) })}`}
        </p>
      </div>
    </>
  )
}
