import { context, propagation, ROOT_CONTEXT } from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { AWSXRayPropagator } from "@opentelemetry/propagator-aws-xray";
import { ProtobufTraceSerializer } from "@opentelemetry/otlp-transformer";
import { createTracePublisher } from "./xray.ts";
import type { IncomingHttpHeaders } from "node:http";

interface TracingOptions {
  region: string;
  service: string;
  logGroup: string;
}

export function createTracing({ region, service, logGroup }: TracingOptions) {
  // Strands uses OTEL_SERVICE_NAME as its instrumentation scope. Keep service identity on the resource.
  process.env.OTEL_SERVICE_NAME = "strands-agents";
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      ...Object.fromEntries(
        (process.env.OTEL_RESOURCE_ATTRIBUTES ?? "")
          .split(",")
          .filter((item) => item.includes("="))
          .map((item) => item.split("=", 2)),
      ),
      "service.name": service,
    }),
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  });
  provider.register({ propagator: new AWSXRayPropagator() });

  const publish = createTracePublisher(region, logGroup);

  // The server serializes invocations, so the exporter holds exactly one session.
  return async function trace<T>(
    sessionId: string,
    headers: IncomingHttpHeaders,
    run: () => Promise<T>,
  ) {
    try {
      const result = await context.with(
        propagation.extract(ROOT_CONTEXT, headers),
        run,
      );
      await provider.forceFlush();
      const spans = exporter.getFinishedSpans();
      for (const span of spans) span.attributes["session.id"] = sessionId;
      const bytes = ProtobufTraceSerializer.serializeRequest(spans);
      if (!bytes?.length) throw new Error("Missing trace");

      await publish(Buffer.from(bytes));
      const traceId = spans
        .find(
          (span) => span.attributes["gen_ai.operation.name"] === "invoke_agent",
        )
        ?.spanContext().traceId;
      return { result, traceId };
    } finally {
      exporter.reset();
    }
  };
}
