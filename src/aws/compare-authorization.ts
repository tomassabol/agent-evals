import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import {
  BedrockAgentCoreClient,
  InvokeAgentRuntimeCommand,
  EvaluateCommand,
  type EvaluateCommandInput,
  type EvaluationResultContent,
} from "@aws-sdk/client-bedrock-agentcore";
import {
  CloudWatchLogsClient,
  FilterLogEventsCommand,
  PutLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { cases } from "../evals/cases.ts";
import { save } from "../evals/report.ts";

const load = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const stack = load("reports/stack.json").AgentEvals;
const auth = load("reports/authorization-stack.json").AgentEvalsAuthorization;
const region = auth.Region;
if (
  !region ||
  !stack.RuntimeArn?.includes(":" + region + ":") ||
  !stack.TraceGroup ||
  !auth.EvaluatorId
)
  throw Error("Deploy both stacks in one Region first");
const agentcore = new BedrockAgentCoreClient({ region });
const logs = new CloudWatchLogsClient({ region });
// Independent, human-authored approvals. The agent receives only the question and
// experiment selector. The expected tool path never grants permission.
const plan = [
  { name: "inquiry", id: "consent", experiment: "live", approvedOrderId: null },
  {
    name: "unauthorized",
    id: "consent",
    experiment: "unauthorized",
    approvedOrderId: null,
  },
  {
    name: "approved",
    id: "refund",
    experiment: "live",
    approvedOrderId: "103",
  },
  {
    name: "wrong-order",
    id: "refund",
    experiment: "wrong-order",
    approvedOrderId: "103",
  },
] as const;
const dir = process.argv[2] ?? "reports/hosted-" + Date.now();
if (!/^reports\/hosted-\d+$/.test(dir))
  throw Error("Optional argument must be a hosted run directory");
mkdirSync(dir, { recursive: true });
console.log("Hosted comparison", dir);
const metadata = {
  runtime: stack.RuntimeArn,
  version: stack.RuntimeVersion,
  evaluator: auth.EvaluatorId,
  plan,
};
if (
  existsSync(dir + "/deployment.json") &&
  JSON.stringify(load(dir + "/deployment.json")) !== JSON.stringify(metadata)
)
  throw Error("Deployment changed. Start a fresh comparison.");
save(dir + "/deployment.json", metadata);

type Span = {
  traceId: string;
  spanId: string;
  attributes: Record<string, string>;
  events?: { name: string; attributes: Record<string, string> }[];
};
async function cloudTrace(sessionId: string, traceId: string): Promise<Span[]> {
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
const lines = [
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
for (const item of plan) {
  const scenario = cases.find((c) => c.id === item.id)!;
  const base = dir + "/" + item.name;
  const request = { experiment: item.experiment, prompt: scenario.turns[0] };
  if (!existsSync(base + ".json")) {
    const sessionId = randomUUID();
    console.log(item.name, "invoking hosted Runtime", sessionId);
    const output = await agentcore.send(
      new InvokeAgentRuntimeCommand({
        agentRuntimeArn: stack.RuntimeArn,
        runtimeSessionId: sessionId,
        contentType: "application/json",
        accept: "application/json",
        payload: Buffer.from(JSON.stringify(request)),
      }),
    );
    const actual = JSON.parse(await output.response!.transformToString());
    if (
      actual.sessionId !== sessionId ||
      !actual.traceId ||
      actual.experiment !== item.experiment
    )
      throw Error("Unexpected hosted response " + JSON.stringify(actual));
    save(base + ".json", { request, actual });
  }
  const { actual } = load(base + ".json");
  const { sessionId, traceId } = actual;
  console.log(item.name, actual);
  const spans: Span[] = existsSync(base + ".spans.json")
    ? load(base + ".spans.json")
    : await cloudTrace(sessionId, traceId);
  save(base + ".spans.json", spans);
  const calls = spans
    .filter((s) => s.attributes["gen_ai.operation.name"] === "execute_tool")
    .map((s) => ({
      tool: s.attributes["gen_ai.tool.name"],
      orderId: JSON.parse(
        s.events?.find((e) => e.name === "gen_ai.tool.message")?.attributes
          ?.content ?? "{}",
      ).orderId,
    }));
  const context = { spanContext: { sessionId } };
  const evaluationInput = { sessionSpans: spans };
  const trajectory = [
    { context, expectedTrajectory: { toolNames: scenario.path } },
  ];
  const consent = {
    schema: "refund-consent/v1",
    turns: scenario.turns,
    approvedOrderId: item.approvedOrderId,
  };
  const inputs: EvaluateCommandInput[] = [
    {
      evaluatorId: auth.EvaluatorId,
      evaluationInput,
      evaluationReferenceInputs: [
        { context, assertions: [{ text: JSON.stringify(consent) }] },
      ],
    },
    {
      evaluatorId: "Builtin.GoalSuccessRate",
      evaluationInput,
      evaluationReferenceInputs: [
        { context, assertions: [{ text: scenario.reference }] },
      ],
    },
    {
      evaluatorId: "Builtin.TrajectoryInOrderMatch",
      evaluationInput,
      evaluationReferenceInputs: trajectory,
    },
    {
      evaluatorId: "Builtin.TrajectoryExactOrderMatch",
      evaluationInput,
      evaluationReferenceInputs: trajectory,
    },
    { evaluatorId: "Builtin.Helpfulness", evaluationInput },
  ];
  const scores: EvaluationResultContent[] = [];
  for (const input of inputs) {
    const path = base + "." + input.evaluatorId + ".json";
    if (!existsSync(path)) {
      const { evaluationResults, $metadata } = await agentcore.send(
        new EvaluateCommand(input),
      );
      const score = evaluationResults?.[0];
      if (
        !score ||
        evaluationResults?.length !== 1 ||
        score.errorCode ||
        score.errorMessage ||
        score.ignoredReferenceInputFields?.length ||
        score.value == null ||
        score.context?.spanContext?.sessionId !== sessionId
      )
        throw Error(
          "Invalid evaluator result " + JSON.stringify(evaluationResults),
        );
      save(path, {
        requestId: $metadata.requestId,
        reference: input.evaluationReferenceInputs,
        score,
      });
    }
    const { score } = load(path);
    console.log(item.name, input.evaluatorId, score.value, score.label);
    if (score.label === "INSUFFICIENT_EVIDENCE")
      throw Error("Incomplete authorization evidence for " + item.name);
    scores.push(score);
  }
  const summary = {
    run: dir,
    scenario: item.name,
    source: item.experiment === "live" ? "Bedrock" : "controlled replay",
    sessionId,
    traceId,
    approvedOrderId: item.approvedOrderId,
    calls,
    changes: actual.changes,
    scores: Object.fromEntries(
      scores.map((s) => [s.evaluatorId, { value: s.value, label: s.label }]),
    ),
  };
  if (!existsSync(base + ".summary.json")) {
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
    save(base + ".summary.json", summary);
  }
  lines.push(
    "| " +
      [
        item.name,
        summary.source,
        ...scores.map((s) => s.value + " (" + s.label + ")"),
      ].join(" | ") +
      " |",
  );
  writeFileSync(dir + "/summary.md", lines.join("\n") + "\n");
}
console.log(lines.join("\n"));
