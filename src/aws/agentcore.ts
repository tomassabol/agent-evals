import { appendFileSync, readFileSync } from "node:fs";
import {
  BedrockAgentCoreClient,
  EvaluateCommand,
} from "@aws-sdk/client-bedrock-agentcore";
import { required } from "../agent/agent.ts";
import { loadRun, save } from "../evals/report.ts";
import { evaluations } from "./requests.ts";

const dir = process.argv[2];
const run = loadRun(dir);
const client = new BedrockAgentCoreClient({ region: required("AWS_REGION") });
const results = [];
const floor = !process.env.MIN_GOAL_SCORE
  ? undefined
  : Number(process.env.MIN_GOAL_SCORE);
if (floor !== undefined && (!Number.isFinite(floor) || floor < 0 || floor > 1))
  throw new Error("MIN_GOAL_SCORE must be between zero and one");
const file = dir + "/agentcore-" + Date.now() + ".json";
console.log("AgentCore results", file);
for (const row of run.rows) {
  const spans = JSON.parse(
    readFileSync(dir + "/traces/" + row.sessionId + ".json", "utf8"),
  );
  for (const input of evaluations(
    row,
    spans,
    process.env.CUSTOM_EVALUATOR_ID,
  )) {
    const { evaluationResults } = await client.send(new EvaluateCommand(input));
    if (!evaluationResults?.length) throw new Error("Missing AgentCore scores");
    for (const score of evaluationResults) {
      results.push({
        id: row.id,
        variant: row.variant,
        trial: row.trial,
        sessionId: row.sessionId,
        score,
      });
      save(file, results);
      console.log(
        row.id,
        row.variant,
        score.evaluatorId,
        score.value,
        score.label,
      );
      if (
        score.errorCode ||
        score.errorMessage ||
        score.ignoredReferenceInputFields?.length ||
        (score.value == null && !score.label)
      )
        throw new Error("Incomplete AgentCore evaluation. Inspect " + file);
    }
  }
}
const lines = [
  "## AgentCore scores",
  "",
  "| Evaluator | Variant | Mean | Count |",
  "|---|---|---:|---:|",
];
for (const id of new Set(results.map((r) => r.score.evaluatorId))) {
  for (const variant of ["baseline", "candidate"]) {
    const values = results
      .filter((r) => r.score.evaluatorId === id && r.variant === variant)
      .map((r) => r.score.value)
      .filter((v) => v !== undefined);
    const mean = values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : undefined;
    lines.push(
      "| " +
        [id, variant, mean?.toFixed(3) ?? "n/a", values.length].join(" | ") +
        " |",
    );
    if (
      id === "Builtin.GoalSuccessRate" &&
      variant === "candidate" &&
      floor !== undefined &&
      (mean === undefined || mean < floor)
    ) {
      lines.push("");
      console.error("Candidate goal score below required floor", floor);
      process.exitCode = 1;
    }
  }
}
const summary = lines.join("\n") + "\n";
console.log(summary);
appendFileSync(dir + "/summary.md", "\n" + summary);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, "\n" + summary);
