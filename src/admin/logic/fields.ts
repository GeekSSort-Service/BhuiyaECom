// A refused form's problems, box by box. The server names each wrong box (`fields`) by the name the request used:
// `name`, `items[2].quantity`. A screen says which boxes it shows; a problem is put under its box, and the line under
// the whole form says only what has no box on this screen.

export type FieldProblem = { field: string; message: string }

/** The boxes a screen shows: names as sent, or patterns for rows (`/^items\[\d+\]\.quantity$/`). */
export type Boxes = readonly (string | RegExp)[]

/** The server's problems, by box name; the first one for a box wins. */
export function byBox(fields: readonly FieldProblem[]): Record<string, string> {
  const found: Record<string, string> = {}
  for (const { field, message } of fields) if (!(field in found)) found[field] = message
  return found
}

export function hasBox(boxes: Boxes, name: string): boolean {
  return boxes.some((box) => (typeof box === "string" ? box === name : box.test(name)))
}

/**
 * What the line under the whole form says. Without named boxes: the server's message, as before. When every named
 * box is on the screen: only a pointer to them. Otherwise the server's whole message, so nothing is lost.
 */
export function formLine(message: string, fields: readonly FieldProblem[], boxes: Boxes): string {
  if (fields.length === 0) return message
  const names = Object.keys(byBox(fields))
  if (!names.every((name) => hasBox(boxes, name))) return message
  return names.length === 1 ? "One box needs fixing: see the words under it." : `${names.length} boxes need fixing: see the words under each.`
}

/** The id of the words under a box: letters, digits and dashes only, so it is safe in `aria-describedby`. */
export function problemId(prefix: string, name: string): string {
  return `${prefix}-problem-${name}`.replace(/[^A-Za-z0-9]+/g, "-")
}
