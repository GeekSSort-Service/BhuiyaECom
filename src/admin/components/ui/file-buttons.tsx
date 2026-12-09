import { FileSpreadsheet, FileText } from "lucide-react"
import { useState } from "react"
import { download } from "../../api"
import { toast } from "./kit"
import { words } from "../../lang"

// the words are the Reports page's, where these buttons started
const t = words("reports")

/** Two buttons: the same thing as Excel and as CSV. */
export function FileButtons({ what, path, fallback }: { what: string; path: (format: "xlsx" | "csv") => string; fallback: string }) {
  const [busy, setBusy] = useState<"" | "xlsx" | "csv">("")
  const save = async (format: "xlsx" | "csv") => {
    setBusy(format)
    try {
      const name = await download(path(format), `${fallback}.${format}`)
      toast(t("Saved {name}", { name }))
    } catch (problem) {
      toast((problem as Error).message, true)
    } finally {
      setBusy("")
    }
  }
  return (
    <span className="flex flex-wrap justify-end gap-2">
      <button type="button" className="quiet" disabled={!!busy} aria-busy={busy === "xlsx" || undefined} aria-label={t("Download {what} as Excel", { what })} onClick={() => save("xlsx")}>
        <FileSpreadsheet size={16} aria-hidden /> Excel (.xlsx)
      </button>
      <button type="button" className="quiet" disabled={!!busy} aria-busy={busy === "csv" || undefined} aria-label={t("Download {what} as CSV", { what })} onClick={() => save("csv")}>
        <FileText size={16} aria-hidden /> CSV
      </button>
    </span>
  )
}
