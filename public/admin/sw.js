// The admin as an installed phone app. This worker keeps only the app's own files (the shell: scripts, styles, icons)
// and the offline page. It never keeps an answer from the server: orders, stock and money always come fresh, and an
// address it does not know is left to the browser untouched.
//
// Pages: from the network; without a connection, the offline page. Built files (/_next/static/…, named by their contents so
// they never change): from the cache, else the network, then kept. Icons and the app's description: the network first.

const CACHE = "shell-v1"
const OFFLINE = "/admin/offline.html"
const SHELL = [OFFLINE, "/admin/manifest.webmanifest", "/admin/icons/icon.svg", "/admin/icons/icon-192.png", "/admin/icons/icon-512.png"]

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  )
})

/** At most this many built files are kept: older versions go after an update. */
const MOST = 80

async function keep(request, answer) {
  const cache = await caches.open(CACHE)
  await cache.put(request, answer)
  const kept = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith("/_next/static/"))
  await Promise.all(kept.slice(0, Math.max(0, kept.length - MOST)).map((r) => cache.delete(r)))
}

self.addEventListener("fetch", (event) => {
  const request = event.request
  if (request.method !== "GET") return
  const url = new URL(request.url)
  // only this site's own app files, by an allowed list; the server and other sites are not touched
  if (url.origin !== self.location.origin) return

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE).then((page) => page ?? Response.error())))
    return
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (kept) =>
          kept ??
          fetch(request).then((answer) => {
            if (answer.ok) event.waitUntil(keep(request, answer.clone()))
            return answer
          }),
      ),
    )
    return
  }

  // the icons, the app's description and the offline page: fresh when there is a connection
  if (SHELL.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match(request).then((kept) => kept ?? Response.error())))
  }
})
