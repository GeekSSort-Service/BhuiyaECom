// The three promises that matter at the moment of buying, beside the buy box: fresh, delivered, pay when it arrives.
// The words and icons are the home page's (trustItems); the fourth ("help") stays on the home page.
import { t } from "@/shop/i18n/t"
import { trustItems } from "@/shop/home/TrustStrip"

export function ProductAssurances() {
  return (
    <ul className="assurances" role="list" aria-label={t("home.trust.label")}>
      {trustItems()
        .slice(0, 3)
        .map((item) => (
          <li key={item.title}>
            <span className="assurance-icon" aria-hidden="true">
              {item.icon}
            </span>
            <p>
              <strong>{item.title}</strong>
              <span>{item.text}</span>
            </p>
          </li>
        ))}
    </ul>
  )
}
