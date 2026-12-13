// The zones the shop delivers to, one card each. The fee is optional: the owner sets fees in the admin and they are not
// read here yet, so until they are wired in the page passes names only and no amount is shown (never a guessed one).
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"

export type DeliveryZone = {
  name: string
  note?: string
  /** In minor units (toea for kina). 0 shows "Free". */
  fee?: { minor: number; currencyCode: string }
}

export function DeliveryZones({ zones }: { zones: DeliveryZone[] }) {
  return (
    <ul className="delivery-zones" role="list" aria-label={t("coverage.zones")}>
      {zones.map((zone) => (
        <li key={zone.name} className="delivery-zone">
          <h2>{zone.name}</h2>
          {zone.note && <p>{zone.note}</p>}
          {zone.fee && (
            <dl>
              <dt>{t("coverage.fee")}</dt>
              <dd>{zone.fee.minor === 0 ? t("coverage.free") : formatMoney(zone.fee.minor, zone.fee.currencyCode)}</dd>
            </dl>
          )}
        </li>
      ))}
    </ul>
  )
}
