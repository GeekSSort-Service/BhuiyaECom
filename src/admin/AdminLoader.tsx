"use client"

import dynamic from "next/dynamic"

// ssr: false is only allowed in a client component, hence this small wrapper
const AdminRoot = dynamic(() => import("./AdminRoot"), {
  ssr: false,
  loading: () => <p style={{ padding: 16 }}>Loading…</p>,
})

export function AdminLoader() {
  return <AdminRoot />
}
