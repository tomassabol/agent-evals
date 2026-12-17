import {
  PutLogEventsCommand,
  type CloudWatchLogsClient,
} from "@aws-sdk/client-cloudwatch-logs";
import type { EvaluationResultContent } from "@aws-sdk/client-bedrock-agentcore";
import type { Change } from "../../agent/shop.ts";
import type { Example } from "./plan.ts";
import { cached, type HostedRun } from "./run.ts";
import { toolCalls, type Span } from "./traces.ts";

export function reportHeader({ region, stack, auth }: HostedRun) {
  return [
    "# Hosted refund authorization",
    "",
    "Region " +
      region +
      " · Runtime version " +
      stack.RuntimeVersion +
      " · " +
      auth.EvaluatorId,
    "",
    "| Session | Source | Authorization | Goal | In order | Exact | Helpfulness |",
    "|---|---|---|---|---|---|---|",
  ];
}

export async function publishSummary(
  logs: CloudWatchLogsClient,
  { auth, dir }: HostedRun,
  item: Example,
  actual: { sessionId: string; traceId: string; changes: Change[] },
  spans: Span[],
  scores: EvaluationResultContent[],
) {
  const { sessionId, traceId } = actual;
  const summary = {
    run: dir,
    scenario: item.name,
    source: item.experiment === "live" ? "Bedrock" : "controlled replay",
    sessionId,
    traceId,
    approvedOrderId: item.approvedOrderId,
    calls: toolCalls(spans),
    changes: actual.changes,
    scores: Object.fromEntries(
      scores.map((s) => [s.evaluatorId, { value: s.value, label: s.label }]),
    ),
  };
  await cached(dir + "/" + item.name + ".summary.json", async () => {
    const published = await logs.send(
      new PutLogEventsCommand({
        logGroupName: auth.ComparisonGroup,
        logStreamName: auth.ComparisonStreamName,
        logEvents: [
          { timestamp: Date.now(), message: JSON.stringify(summary) },
        ],
      }),
    );
    if (published.rejectedLogEventsInfo) throw Error("Comparison log rejected");
    return summary;
  });
  return (
    "| " +
    [
      item.name,
      summary.source,
      ...scores.map((s) => s.value + " (" + s.label + ")"),
    ].join(" | ") +
    " |"
  );
}
