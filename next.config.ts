import type { NextConfig } from "next"

const config: NextConfig = {
  // a self-contained server for the container image (see Dockerfile)
  output: "standalone",
  poweredByHeader: false,
  // files read at run time by the API docs routes (src/server/api-docs.ts) must be copied into the standalone build
  outputFileTracingIncludes: {
    "/api/docs/**": ["./docs/openapi/**", "./node_modules/@scalar/api-reference/dist/browser/standalone.js"],
  },
  // Loaded by Node itself, not bundled: OpenTelemetry patches these modules as they load.
  serverExternalPackages: [
    "pg",
    "ioredis",
    "@opentelemetry/api",
    "@opentelemetry/sdk-node",
    "@opentelemetry/auto-instrumentations-node",
    "@opentelemetry/exporter-trace-otlp-http",
    "@opentelemetry/exporter-metrics-otlp-http",
    "@opentelemetry/sdk-metrics",
    "@opentelemetry/resources",
    "@opentelemetry/semantic-conventions",
  ],
  async headers() {
    return [
      {
        // the admin's service worker lives in /admin/ but covers the page /admin itself
        source: "/admin/sw.js",
        headers: [
          { key: "Service-Worker-Allowed", value: "/admin" },
          { key: "Cache-Control", value: "no-cache" },
        ],
      },
    ]
  },
}

export default config
