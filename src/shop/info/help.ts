// The help centre's questions, grouped by topic. Every answer is true of the shop today (cash on delivery, guest tracking,
// two delivery zones; docs/png-conversion-plan.md C2). The returns topic exists only once the owner writes the policy.
import { t } from "@/shop/i18n/t"

export type HelpQuestion = { question: string; answer: string; link?: { href: string; label: string } }
export type HelpGroup = { id: string; title: string; questions: HelpQuestion[] }

/** What only the owner can say; each part is left out until given. */
export type HelpExtras = { returns?: string }

export function helpGroups(extras: HelpExtras = {}): HelpGroup[] {
  const groups: HelpGroup[] = [
    {
      id: "ordering",
      title: t("help.group.ordering"),
      questions: [
        { question: t("help.q.account"), answer: t("help.a.account") },
        { question: t("help.q.howOrder"), answer: t("help.a.howOrder") },
        { question: t("help.q.after"), answer: t("help.a.after") },
      ],
    },
    {
      id: "delivery",
      title: t("help.group.delivery"),
      questions: [
        { question: t("help.q.where"), answer: t("help.a.where"), link: { href: "/coverage", label: t("help.link.where") } },
        { question: t("help.q.fee"), answer: t("help.a.fee") },
      ],
    },
    { id: "payment", title: t("help.group.payment"), questions: [{ question: t("help.q.pay"), answer: t("help.a.pay") }] },
    {
      id: "tracking",
      title: t("help.group.tracking"),
      questions: [
        { question: t("help.q.track"), answer: t("help.a.track"), link: { href: "/track", label: t("help.link.track") } },
        { question: t("help.q.number"), answer: t("help.a.number") },
      ],
    },
  ]
  const returns = extras.returns?.trim()
  if (returns) groups.push({ id: "returns", title: t("help.group.returns"), questions: [{ question: t("help.q.returns"), answer: returns }] })
  return groups
}
