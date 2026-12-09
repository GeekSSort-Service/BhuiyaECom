// A caller must not be able to dodge a per-address limit by claiming to be somebody else (RULES.md section 11).
// The Rust server counts attempts per client address and believes forwarding headers only from our own proxy, so nginx has to
// overwrite them with the address it really saw. A tracking lookup with an empty body counts as an attempt and answers 400,
// so this places no order. It uses up this machine's tracking limit for ten minutes.
// One run uses the limit up for ten minutes, so a second run in that time would pass without testing anything: it runs once, on desktop.
import { expect, test } from "@playwright/test"

test("claiming other addresses in forwarding headers does not get around a per-address limit", async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one run per ten minutes (see the top of the file)")
  const statuses: number[] = []
  for (let i = 1; i <= 25; i++) {
    const claimed = `198.51.100.${i}`
    const answer = await request.post("/api/store/kc/track", {
      data: {},
      headers: {
        "x-publishable-api-key": process.env.PUBLISHABLE_KEY ?? "pk_local_development",
        "x-forwarded-for": claimed,
        "cf-connecting-ip": claimed,
      },
    })
    statuses.push(answer.status())
  }
  expect(statuses, "after the limit, the same real address must be refused").toContain(429)
})
