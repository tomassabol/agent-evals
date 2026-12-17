import {
  FilterLogEventsCommand,
  type CloudWatchLogsClient,
} from "@aws-sdk/client-cloudwatch-logs";
import { setTimeout as delay } from "node:timers/promises";
import type { HostedRun } from "./run.ts";

export type Span = {
  traceId: string;
  spanId: string;
  attributes: Record<string, string>;
  events?: { name: string; attributes: Record<string, string> }[];
};
export async function cloudTrace(
  logs: CloudWatchLogsClient,
  { stack, dir }: HostedRun,
  sessionId: string,
  traceId: string,
): Promise<Span[]> {
  const found = new Map<string, Span>();
  for (let round = 0; round < 24; round++) {
    const page = await logs.send(
      new FilterLogEventsCommand({
        logGroupName: stack.TraceGroup,
        filterPattern: '"' + sessionId + '"',
      }),
    );
    for (const e of page.events ?? []) {
      const span = JSON.parse(e.message ?? "{}");
      if (
        span.traceId === traceId &&
        span.attributes?.["session.id"] === sessionId
      )
        found.set(span.spanId, span);
    }
    const spans = [...found.values()];
    const kinds = spans.map((s) => s.attributes["gen_ai.operation.name"]);
    if (
      kinds.includes("invoke_agent") &&
      kinds.includes("chat") &&
      kinds.filter((k) => k === "chat").length ===
        kinds.filter((k) => k === "execute_tool").length + 1
    )
      return spans;
    await delay(3500);
  }
  throw Error(
    "Missing complete CloudWatch spans for " +
      sessionId +
      ". Re-run with " +
      dir,
  );
}

export function toolCalls(spans: Span[]) {
  return spans
    .filter((s) => s.attributes["gen_ai.operation.name"] === "execute_tool")
    .map((s) => ({
      tool: s.attributes["gen_ai.tool.name"],
      orderId: JSON.parse(
        s.events?.find((e) => e.name === "gen_ai.tool.message")?.attributes
          ?.content ?? "{}",
      ).orderId,
    }));
}
