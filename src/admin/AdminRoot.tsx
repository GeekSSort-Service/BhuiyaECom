"use client"

// The admin screens as one client-side app inside the Next.js monolith. They keep their own hash routing
// (/admin#/orders), so the whole admin is the single page /admin. Mounted without server rendering: it reads
// localStorage and sessionStorage from the first draw.
import { useEffect } from "react"
import { App } from "./App"
import { acceptBanglaDigits } from "./logic/digits"
import "./style.css"

export default function AdminRoot() {
  useEffect(() => {
    acceptBanglaDigits()
    // The installed phone app's helper (public/admin/sw.js): keeps the app's own files and shows the offline page.
    // Browsers allow it only on https (or this computer itself); elsewhere it is simply not there.
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin" }).catch(() => {})
    }
  }, [])
  return <App />
}
