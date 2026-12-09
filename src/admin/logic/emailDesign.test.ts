import { describe, expect, it } from "vitest"
import { hiddenFromCustomers } from "./emailDesign"

describe("a logo customers could not see", () => {
  it("is one on this computer or on a private network", () => {
    for (const url of ["http://localhost:9000/static/a.png", "http://127.0.0.1:9100/a", "http://[::1]/a", "http://192.168.0.5/a", "http://10.0.0.2/a", "http://172.20.1.1/a", "http://shop.local/a", "http://api.localhost/a", "not an address"]) expect(hiddenFromCustomers(url), url).toBe(true)
  })

  it("is not one on a public address", () => {
    for (const url of ["https://api.shop.com/static/a.png", "https://172.40.1.1/a", "https://localhost.shop.com/a"]) expect(hiddenFromCustomers(url), url).toBe(false)
  })
})
