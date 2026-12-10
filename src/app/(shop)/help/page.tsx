// The help centre (public). The answers are the shop's fixed facts; the contact block is the owner's, read from the store API on
// each request and drawn only for the parts the owner has set (none set, or the read failed: no block). The returns policy
// joins (helpGroups `returns`) once the owner writes it.
import type { Metadata } from "next"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { t } from "@/shop/i18n/t"
import { readShopContact } from "@/shop/info/contact"
import { HelpCentre } from "@/shop/info/HelpCentre"
import { helpGroups } from "@/shop/info/help"
import { PageTitle } from "@/shop/layout/PageTitle"

export const metadata: Metadata = { title: t("help.title"), description: t("help.intro") }

export default async function HelpPage() {
  await connection()
  const contact = await readShopContact({ clientIp: await shopperAddress() })
  return (
    <div className="info-page">
      <PageTitle>{t("help.title")}</PageTitle>
      <p className="info-intro">{t("help.intro")}</p>
      <HelpCentre groups={helpGroups()} contact={contact ?? undefined} />
    </div>
  )
}
