// A month and a year to choose from. Desktop Firefox and Safari show `<input type="month">` as a plain text box.

import { digits, t } from "@/admin/lang"

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** `value` is `2026-11`, or `""` for none when `optional`. */
export function MonthPicker({
  label,
  value,
  onChange,
  years,
  optional,
}: {
  label: string
  value: string
  onChange: (month: string) => void
  /** First and last year offered. */
  years: [number, number]
  optional?: boolean
}) {
  const [year = "", month = ""] = value.split("-")
  const [first, last] = years
  const set = (y: string, m: string) => onChange(y && m ? `${y}-${m}` : "")
  // choosing one part of an empty value fills the other with something sensible
  const withYear = year || String(new Date().getFullYear())
  return (
    <div role="group" aria-label={label} className="flex gap-2">
      <select aria-label={t("{label}: month", { label })} value={month} onChange={(e) => set(e.target.value ? withYear : "", e.target.value)}>
        {optional && <option value="">{t("No month")}</option>}
        {MONTHS.map((name, i) => (
          <option key={name} value={String(i + 1).padStart(2, "0")}>
            {t(name)}
          </option>
        ))}
      </select>
      <select aria-label={t("{label}: year", { label })} value={year} disabled={optional && !month} onChange={(e) => set(e.target.value, month)} className="w-auto!">
        {optional && !month && <option value="">{t("Year")}</option>}
        {Array.from({ length: last - first + 1 }, (_, i) => String(first + i)).map((y) => (
          <option key={y} value={y}>
            {digits(y)}
          </option>
        ))}
      </select>
    </div>
  )
}
