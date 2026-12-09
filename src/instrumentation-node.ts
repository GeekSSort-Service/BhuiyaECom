// OpenTelemetry for the server: traces and metrics go to the collector (infra/otel), which hands traces to Jaeger and
// metrics to Prometheus. Where to send is read from the standard OTEL_* variables (.env.example).
//   OTEL_EXPORTER_OTLP_ENDPOINT   the collector's OTLP/HTTP address
//   OTEL_SERVICE_NAME             name shown in Jaeger and Grafana
//   OTEL_SDK_DISABLED=true        turns it all off
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node"
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http"
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http"
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics"
import { NodeSDK } from "@opentelemetry/sdk-node"

const globalForOtel = globalThis as unknown as { otelStarted?: boolean }

if (process.env.OTEL_SDK_DISABLED !== "true" && !globalForOtel.otelStarted) {
  globalForOtel.otelStarted = true

  const sdk = new NodeSDK({
    traceExporter: new OTLPTraceExporter(),
    metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: 15_000 })],
    instrumentations: [
      getNodeAutoInstrumentations({
        // one span per file read is noise
        "@opentelemetry/instrumentation-fs": { enabled: false },
        "@opentelemetry/instrumentation-dns": { enabled: false },
        "@opentelemetry/instrumentation-net": { enabled: false },
      }),
    ],
  })
  sdk.start()

  // send what is still waiting when the server stops
  const stop = () => {
    sdk.shutdown().catch(() => {})
  }
  process.once("SIGTERM", stop)
  process.once("SIGINT", stop)
}
