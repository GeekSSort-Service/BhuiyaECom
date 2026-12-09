// "Connect scanner" beside a scan box: for a USB scanner that does not type by itself (serial). Allowed once, then it
// connects on its own. Shown only where the browser can (Chrome or Edge on a computer); a scanner that types needs nothing.
import { ScanBarcode } from "lucide-react"
import { connectScanner, useScanner } from "../logic/scanner"
import { words } from "../lang"

const t = words("shell")

export function ConnectScanner() {
  const { supported, on } = useScanner()
  if (!supported) return null
  if (on)
    return (
      <span role="status" className="flex flex-none items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold text-(--good)">
        <ScanBarcode size={16} aria-hidden /> {t("Scanner connected")}
      </span>
    )
  return (
    <button type="button" className="quiet flex-none whitespace-nowrap" onClick={() => void connectScanner()}>
      <ScanBarcode size={16} aria-hidden /> {t("Connect scanner")}
    </button>
  )
}
