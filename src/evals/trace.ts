import { SpanKind, type HrTime } from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

// This runner is deliberately serial. Export one session to disk at a time.
process.env.OTEL_SERVICE_NAME = "strands-agents";
const exporter = new InMemorySpanExporter();
const provider = new NodeTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)],
});
provider.register();
function nanos([seconds, ns]: HrTime) {
  return String(BigInt(seconds) * 1000000000n + BigInt(ns));
}
export async function collect(sessionId: string) {
  await provider.forceFlush();
  const spans = exporter
    .getFinishedSpans()
    .filter((s) => s.instrumentationScope.name === "strands-agents")
    .map((s) => ({
      traceId: s.spanContext().traceId,
      spanId: s.spanContext().spanId,
      parentSpanId: s.parentSpanContext?.spanId,
      name: s.name,
      kind: SpanKind[s.kind],
      scope: s.instrumentationScope,
      startTimeUnixNano: nanos(s.startTime),
      endTimeUnixNano: nanos(s.endTime),
      attributes: { ...s.attributes, "session.id": sessionId },
      events: s.events.map((e) => ({
        name: e.name,
        attributes: e.attributes,
        timeUnixNano: nanos(e.time),
      })),
      status: s.status,
    }));
  exporter.reset();
  if (
    !spans.some(
      (s) =>
        s.name.startsWith("invoke_agent ") &&
        s.events.some((e) => e.name === "gen_ai.choice"),
    )
  )
    throw new Error(
      "Missing Strands events. Check OTEL_SERVICE_NAME, OTEL_SEMCONV_STABILITY_OPT_IN and OTEL_SDK_DISABLED.",
    );
  return spans;
}
