// The first stop of the keyboard, before the top bar and the header: jumps past them to the page's title (id="content").
// Off screen until it has the focus (`.skip-link`, header.css).
import { t } from "@/shop/i18n/t"

export function SkipLink() {
  return (
    <a className="skip-link" href="#content">
      {t("nav.skip")}
    </a>
  )
}
