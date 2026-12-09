/** Would a customer's mail app be unable to fetch a picture from here? True for this computer and private networks:
 * the shop's own screens can show it, nobody else can. */
export function hiddenFromCustomers(url: string): boolean {
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return true
  }
  return /^(localhost|\[::1\]|.*\.local|.*\.localhost|127\..*|10\..*|192\.168\..*|172\.(1[6-9]|2\d|3[01])\..*)$/.test(host)
}
