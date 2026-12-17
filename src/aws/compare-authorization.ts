import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { BedrockAgentCoreClient } from "@aws-sdk/client-bedrock-agentcore";
import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { cases } from "../evals/cases.ts";
import type { Change } from "../agent/shop.ts";
import type { Invocation } from "../runtime/request.ts";
import { invokeRuntime } from "./invoke-runtime.ts";
import { cached, startRun } from "./hosted/run.ts";
import { plan } from "./hosted/plan.ts";
import { cloudTrace } from "./hosted/traces.ts";
import { comparisonInputs, evaluateSession } from "./hosted/evaluation.ts";
import { reportHeader, publishSummary } from "./hosted/report.ts";

interface RuntimeResponse {
  sessionId: string;
  traceId: string;
  experiment: Invocation["experiment"];
  result: string;
  changes: Change[];
}

const run = startRun(process.argv[2]);
const { dir, stack, auth, region } = run;
const agentcore = new BedrockAgentCoreClient({ region });
const logs = new CloudWatchLogsClient({ region });
const lines = reportHeader(run);

for (const item of plan) {
  const scenario = cases.find((scenario) => scenario.id === item.id);
  if (!scenario) throw new Error("Missing scenario " + item.id);
  const base = dir + "/" + item.name;
  const { actual } = await cached(base + ".json", async () => {
    const sessionId = randomUUID();
    console.log(item.name, "invoking hosted Runtime", sessionId);
    const request = { experiment: item.experiment, prompt: scenario.turns[0] };
    const response = await invokeRuntime(
      agentcore,
      stack.RuntimeArn,
      sessionId,
      request,
    );
    if (!response) throw new Error("Missing hosted response");
    const actual: RuntimeResponse = JSON.parse(response);
    if (
      actual.sessionId !== sessionId ||
      !actual.traceId ||
      actual.experiment !== request.experiment
    ) {
      throw new Error("Unexpected hosted response " + JSON.stringify(actual));
    }
    return { request, actual };
  });
  console.log(item.name, actual);

  const { sessionId, traceId } = actual;
  const spans = await cached(base + ".spans.json", () =>
    cloudTrace(logs, run, sessionId, traceId),
  );
  const inputs = comparisonInputs(
    auth.EvaluatorId,
    item,
    scenario,
    sessionId,
    spans,
  );
  const scores = await evaluateSession(
    agentcore,
    inputs,
    sessionId,
    base,
    item.name,
  );
  lines.push(await publishSummary(logs, run, item, actual, spans, scores));
  writeFileSync(dir + "/summary.md", lines.join("\n") + "\n");
}
console.log(lines.join("\n"));
