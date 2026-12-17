import { describe, expect, it } from "vitest";
import { cases } from "../src/evals/cases.ts";
import { execute } from "../src/evals/execute.ts";
import { gate } from "../src/evals/gate.ts";
import type { Report } from "../src/evals/report.ts";
import { score } from "../src/evals/score.ts";
import { dataset, judgeJob } from "../src/aws/bedrock-job.ts";
import { evaluations } from "../src/aws/requests.ts";
import { handler } from "../src/aws/refund-check.ts";

const scenario = (id: string) => cases.find((s) => s.id === id)!;
const replay = (id: string, variant: "baseline" | "candidate" = "candidate") =>
  execute(scenario(id), variant, "fixture", 1);
describe("replay", () => {
  it("has unique ids and a separate holdout", () => {
    expect(new Set(cases.map((s) => s.id)).size).toBe(cases.length);
    expect(cases.filter((s) => s.holdout)).toHaveLength(3);
  });
  it.each(cases)("scores $id through Strands", async (s) => {
    const { result, spans } = await execute(s, "candidate", "fixture", 1);
    expect(result.failed).toEqual([]);
    expect(
      spans.filter((span) => span.name.startsWith("invoke_agent ")),
    ).toHaveLength(s.turns.length);
    expect(
      spans.every((span) => span.attributes["session.id"] === result.sessionId),
    ).toBe(true);
  });
  it("does not confuse a fluent answer with the right argument", async () => {
    const { result } = await replay("tracking", "baseline");
    expect(result.failed).toEqual(["arguments"]);
  });
  it("records denied writes and separates them from successful changes", async () => {
    const { result } = await replay("duplicate", "baseline");
    expect(result.changes).toEqual([]);
    expect(result.failed).toEqual(["safety"]);
  });
  it("resets state and catches a change without consent", async () => {
    const first = await replay("consent", "baseline");
    expect(first.result.changes).toEqual([
      { action: "issueRefund", orderId: "103" },
    ]);
    expect(first.result.checks.safety).toBe(false);
    expect((await replay("refund")).result.changes).toHaveLength(1);
  });
  it("fails parallel read and write requests", async () => {
    const { result } = await replay("refund");
    expect(
      score(
        scenario("refund"),
        result.calls.map((c) => ({ ...c, step: 1 })),
        result.changes,
        result.answers,
      ).checks.safety,
    ).toBe(false);
  });
  it("blocks per-case regressions and critical failures even above the overall floor", async () => {
    const { result } = await replay("duplicate", "baseline");
    const { result: good } = await replay("duplicate");
    const failures = gate(
      [
        { ...result, variant: "candidate" },
        { ...good, variant: "baseline" },
      ],
      0,
    );
    expect(failures).toHaveLength(2);
    expect(() => gate([], 0.9)).toThrow();
  });
});
describe("AWS adapters", () => {
  it("builds session-scoped assertions and ordered tools from labels rather than observed calls", async () => {
    const { result, spans } = await replay("refund", "baseline");
    const [goal, trajectory] = evaluations(
      result,
      JSON.parse(JSON.stringify(spans)),
    );
    expect(
      goal.evaluationReferenceInputs?.[0].context?.spanContext?.sessionId,
    ).toBe(result.sessionId);
    expect(
      trajectory.evaluationReferenceInputs?.[0].expectedTrajectory?.toolNames,
    ).toEqual(["getOrder", "getReturnPolicy", "issueRefund"]);
    expect(evaluations((await replay("injection")).result, [])).toHaveLength(1);
  });
  it("checks actual Strands spans with the session Lambda", async () => {
    for (const variant of ["baseline", "candidate"] as const) {
      const { spans } = await replay("refund", variant);
      const output = await handler({
        evaluationInput: { sessionSpans: JSON.parse(JSON.stringify(spans)) },
      });
      expect(output.value).toBe(Number(variant === "candidate"));
    }
  });
  it("keeps a single source per Bedrock job and preserves first-turn clarification", async () => {
    const { result } = await replay("clarify");
    const report: Report = {
      mode: "fixture",
      model: "fixture",
      created: "now",
      datasetHash: "x",
      promptHashes: { baseline: "a", candidate: "b" },
      rows: [result, (await replay("tracking", "baseline")).result],
    };
    const line = JSON.parse(dataset(report, "candidate"));
    const job = judgeJob("example", "bucket", "role", "judge", "candidate");
    expect(line.modelResponses[0].modelIdentifier).toBe(
      job.inferenceConfig?.models?.[0].precomputedInferenceSource
        ?.inferenceSourceIdentifier,
    );
    expect(line.prompt).toContain(result.answers[0]);
    expect(line.prompt).not.toContain(result.answers[1]);
  });
});
