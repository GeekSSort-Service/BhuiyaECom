/** A read that decorates a page (banners, menus, rails): when it fails the page still works, so the reason is logged, not shown. */
export async function optional<T>(what: string, read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read()
  } catch (error) {
    console.error(`shop: ${what} could not be read`, error)
    return fallback
  }
}
