// Next.js calls register() once when the server starts. OpenTelemetry is Node-only, so it is loaded only there.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node")
  }
}
