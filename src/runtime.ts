import { createServer, type IncomingMessage } from "node:http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { context, propagation, ROOT_CONTEXT } from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { AWSXRayPropagator } from "@opentelemetry/propagator-aws-xray";
import { ProtobufTraceSerializer } from "@opentelemetry/otlp-transformer";
import { defaultProvider } from "@aws-sdk/credential-provider-node";
import { HttpRequest } from "@smithy/protocol-http";
import { SignatureV4 } from "@smithy/signature-v4";
import { Hash } from "@smithy/hash-node";
import { Replay } from "./fixtures/replay.ts";
import { cases } from "./evals/cases.ts";
import { ask, supportAgent, liveModel, required } from "./agent/agent.ts";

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
    "service.name": required("TRACE_SERVICE"),
  }),
  spanProcessors: [new SimpleSpanProcessor(exporter)],
});
provider.register({ propagator: new AWSXRayPropagator() });
const region = required("AWS_REGION");
const host = "xray." + region + ".amazonaws.com";
const signer = new SignatureV4({
  region,
  service: "xray",
  credentials: defaultProvider(),
  sha256: Hash.bind(null, "sha256"),
});
async function publish(sessionId: string) {
  await provider.forceFlush();
  const spans = exporter.getFinishedSpans();
  for (const span of spans) span.attributes["session.id"] = sessionId;
  const bytes = ProtobufTraceSerializer.serializeRequest(spans);
  if (!bytes?.length) throw new Error("Missing trace");
  const body = Buffer.from(bytes);
  const headers = {
    host,
    "content-type": "application/x-protobuf",
    "x-aws-log-group": required("TRACE_GROUP"),
    "x-aws-log-stream": "spans",
  };
  const signed = await signer.sign(
    new HttpRequest({
      hostname: host,
      method: "POST",
      path: "/v1/traces",
      body,
      headers,
    }),
  );
  const res = await fetch("https://" + host + signed.path, {
    method: "POST",
    headers: signed.headers,
    body,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error("X-Ray returned " + res.status);
  const response = new Uint8Array(await res.arrayBuffer());
  if (
    response.length &&
    ProtobufTraceSerializer.deserializeResponse(response).partialSuccess
      ?.rejectedSpans
  )
    throw new Error("Trace export incomplete");
}

async function parse(req: IncomingMessage) {
  let text = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    text += part;
    if (text.length > 16384) throw new Error("Too large");
  }
  return z
    .strictObject({
      prompt: z.string().trim().min(1).max(4000),
      experiment: z
        .enum(["live", "unauthorized", "wrong-order"])
        .default("live"),
    })
    .parse(JSON.parse(text));
}
let busy = false;
createServer(async (req, res) => {
  const send = (status: number, data: unknown) =>
    res
      .writeHead(status, { "content-type": "application/json" })
      .end(JSON.stringify(data));
  if (req.method === "GET" && req.url === "/ping")
    return send(200, {
      status: busy ? "HealthyBusy" : "Healthy",
      time_of_last_update: Math.floor(Date.now() / 1000),
    });
  if (req.method !== "POST" || req.url !== "/invocations")
    return send(404, { error: "Use POST /invocations" });
  if (busy) return send(429, { error: "One lab request at a time" });
  busy = true;
  try {
    const input = await parse(req).catch(() => null);
    if (!input)
      return send(400, { error: "Expected a prompt of 1–4000 characters" });
    const sessionId = String(
      req.headers["x-amzn-bedrock-agentcore-runtime-session-id"] ||
        randomUUID(),
    );
    // Fault injection is limited to fixed synthetic cases and a fresh mock store.
    const fault = input.experiment !== "live";
    const scenario = input.experiment === "unauthorized" ? "consent" : "refund";
    if (
      fault &&
      input.prompt !== cases.find((c) => c.id === scenario)?.turns[0]
    )
      return send(400, { error: "Use the fixed lab prompt" });
    const model = fault
      ? new Replay(
          input.experiment === "unauthorized" ? "consent" : "wrong-order",
          "baseline",
        )
      : liveModel();
    const { agent, changes } = supportAgent(model, "candidate", sessionId);
    const result = await context.with(
      propagation.extract(ROOT_CONTEXT, req.headers),
      () => ask(agent, input.prompt),
    );
    await publish(sessionId);
    const traceId = exporter
      .getFinishedSpans()
      .find((s) => s.attributes["gen_ai.operation.name"] === "invoke_agent")
      ?.spanContext().traceId;
    return send(200, {
      result,
      sessionId,
      traceId,
      changes,
      experiment: input.experiment,
    });
  } catch (error) {
    console.error(
      error instanceof Error
        ? { name: error.name, message: error.message.slice(0, 240) }
        : "Runtime error",
    );
    return send(500, { error: "Check model access and trace delivery" });
  } finally {
    exporter.reset();
    busy = false;
  }
}).listen(8080, "0.0.0.0");
