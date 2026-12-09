/** The biggest video the server keeps: 50 MB. */
export const MOST_VIDEO_BYTES = 50 * 1024 * 1024

/** Videos a product can have from this screen (the server takes 10). */
export const MOST_VIDEOS = 5

const ENDINGS = [".mp4", ".mov", ".webm"]
const TYPES = ["video/mp4", "video/quicktime", "video/webm"]

/** Why a chosen file cannot be added: "big" (over 50 MB) or "kind" (not an mp4, mov or webm video, or empty); null when it can. */
export function videoProblem(file: { name: string; type: string; size: number }): "big" | "kind" | null {
  const name = file.name.toLowerCase()
  const known = TYPES.includes(file.type) || (file.type === "" && ENDINGS.some((ending) => name.endsWith(ending)))
  if (!known || file.size <= 0) return "kind"
  return file.size > MOST_VIDEO_BYTES ? "big" : null
}
