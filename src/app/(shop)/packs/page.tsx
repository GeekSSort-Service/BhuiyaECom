// Value packs: every bundle on offer now (`GET /store/bundles`), each with its parts, its price against buying them apart, and one
// button that puts the whole pack in the bag (the same add as a product page's "Frequently bought together"). Public page; the
// currency is the shop's region's, read from the API like everything else.
import type { Metadata } from "next"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { BundleCard } from "@/shop/bundles/BundleCard"
import { listAllBundles } from "@/shop/bundles/bundles"
import { ListHeader } from "@/shop/catalogue/ListHeader"
import { t } from "@/shop/i18n/t"
import { getRegion } from "@/shop/region/region"

export const metadata: Metadata = { title: t("packs.title") }

export default async function PacksPage() {
  await connection()
  const call = { clientIp: await shopperAddress() }
  const [bundles, region] = await Promise.all([listAllBundles(call), getRegion(call)])
  return (
    <>
      <ListHeader title={t("packs.title")} description={t("packs.intro")} />
      {bundles.length === 0 ? (
        <p className="empty">{t("packs.empty")}</p>
      ) : (
        <div className="bundle-list packs-list">
          {bundles.map((bundle) => (
            <BundleCard key={bundle.id} bundle={bundle} currencyCode={region.currencyCode} headingLevel={2} />
          ))}
        </div>
      )}
    </>
  )
}
