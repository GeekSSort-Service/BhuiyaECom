// Load smoke test (`pnpm test:load`): two virtual visitors browse for 20 seconds, and the run FAILS if more than 1 in 100
// requests fail or the slowest 5% take longer than P95_MS. It proves the stack holds up and sets a first speed budget; it is
// not a capacity test. nginx allows one address about 10 pages or store calls a second (then answers 429; see
// infra/nginx/templates/default.conf.template), and all of k6 is one address: more VUS than 2 measures that limit, not the shop.
// `pnpm dev` (development mode) is much slower than a production build: for real numbers use `pnpm app:up`.
//   BASE_URL (default http://localhost:8088)   P95_MS (default 800)   VUS (default 2)   DURATION (default 20s)
//   PUBLISHABLE_KEY (default pk_local_development)
import http from "k6/http"
import { check, sleep } from "k6"

const base = __ENV.BASE_URL || "http://localhost:8088"
const key = __ENV.PUBLISHABLE_KEY || "pk_local_development"

export const options = {
  vus: Number(__ENV.VUS || 2),
  duration: __ENV.DURATION || "20s",
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: [`p(95)<${__ENV.P95_MS || 800}`],
    checks: ["rate>0.99"],
  },
}

export default function () {
  const store = { headers: { "x-publishable-api-key": key } }
  const answers = http.batch([
    ["GET", `${base}/`],
    ["GET", `${base}/api/health`],
    ["GET", `${base}/api/store/regions`, null, store],
    ["GET", `${base}/api/store/products?limit=12`, null, store],
  ])
  check(answers[0], { "home is 200": (r) => r.status === 200 })
  check(answers[1], { "health is 200": (r) => r.status === 200 })
  check(answers[2], { "regions is 200": (r) => r.status === 200 })
  check(answers[3], { "products is 200": (r) => r.status === 200 })
  sleep(1)
}
