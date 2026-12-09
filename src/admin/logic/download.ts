// Saving a file the server made. The sign-in token is kept in sessionStorage, which a plain link cannot send, so the
// file is fetched with the token, held as a Blob and saved through a short-lived link.

/** The name in `attachment; filename="sample-shop-report-2026-10.xlsx"`, or `fallback`. Only plain characters are
 *  kept, so a strange header cannot choose a folder or a hidden file. */
export function fileNameFrom(disposition: string | null, fallback: string): string {
  const quoted = /filename="([^"]+)"/i.exec(disposition ?? "")?.[1]
  const bare = /filename=([^;\s]+)/i.exec(disposition ?? "")?.[1]
  const name = (quoted ?? bare ?? "").replace(/[^A-Za-z0-9._-]/g, "").replace(/^\.+/, "")
  return name || fallback
}

/** Hands the bytes to the browser to save under `name`. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.rel = "noopener"
  document.body.append(link)
  link.click()
  link.remove()
  // the browser has the file by the time the click returns; give it a moment anyway
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
