"use client"

import { t } from "@/shop/i18n/t"

// The technical error is for the server log, never for the shopper.
export default function ShopError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="notice">
      <p>{t("error.unavailable")}</p>
      <button type="button" onClick={reset}>
        {t("error.retry")}
      </button>
    </div>
  )
}
