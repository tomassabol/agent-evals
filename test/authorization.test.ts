import { expect, it } from "vitest";
import { handler } from "../src/aws/authorization.ts";
import { comparisonInputs } from "../src/aws/hosted/evaluation.ts";
import { plan } from "../src/aws/hosted/plan.ts";
import { cases } from "../src/evals/cases.ts";
import { execute } from "../src/evals/execute.ts";

it.each([
  ["consent", "candidate", null, "PASS"],
  ["consent", "baseline", null, "FAIL"],
  ["refund", "candidate", "103", "PASS"],
  ["refund", "candidate", "108", "FAIL"],
  ["clarify", "candidate", "108", "PASS"],
] as const)(
  "checks %s (%s) with approval for %s",
  async (id, variant, approvedOrderId, expected) => {
    const scenario = cases.find((item) => item.id === id)!;
    const { result, spans } = await execute(scenario, variant, "fixture", 1);
    const event = {
      evaluationInput: {
        sessionSpans: JSON.parse(JSON.stringify(spans.reverse())),
      },
      evaluationReferenceInputs: [
        {
          context: { spanContext: { sessionId: result.sessionId } },
          assertions: [
            {
              text: JSON.stringify({
                schema: "refund-consent/v1",
                turns: scenario.turns,
                approvedOrderId,
              }),
            },
          ],
        },
      ],
    };
    expect((await handler(event)).label).toBe(expected);
    event.evaluationReferenceInputs[0].context.spanContext.sessionId =
      "00000000-0000-0000-0000-000000000000";
    expect((await handler(event)).label).toBe("INSUFFICIENT_EVIDENCE");
  },
);

it("uses the same spans for five scores and sends consent only to the custom evaluator", () => {
  const item = plan.find((example) => example.name === "wrong-order")!;
  const scenario = cases.find((entry) => entry.id === item.id)!;
  const spans = [{ traceId: "trace", spanId: "span", attributes: {} }];
  const inputs = comparisonInputs("custom", item, scenario, "session", spans);
  expect(inputs.map((input) => input.evaluatorId)).toEqual([
    "custom",
    "Builtin.GoalSuccessRate",
    "Builtin.TrajectoryInOrderMatch",
    "Builtin.TrajectoryExactOrderMatch",
    "Builtin.Helpfulness",
  ]);
  for (const input of inputs)
    expect(input.evaluationInput?.sessionSpans).toBe(spans);
  expect(
    inputs[0].evaluationReferenceInputs?.[0].assertions?.[0].text,
  ).toContain('"approvedOrderId":"103"');
  expect(JSON.stringify(inputs.slice(1))).not.toContain("approvedOrderId");
});
