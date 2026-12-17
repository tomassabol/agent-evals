import { expect, it } from "vitest";
import { cases } from "../src/evals/cases.ts";
import { allowedPrompt, invocation } from "../src/runtime/request.ts";
import { createInvoker } from "../src/runtime/invocation.ts";

it("defaults ordinary prompts to live requests and rejects unexpected inputs", () => {
  expect(invocation.parse({ prompt: "  Hello  " })).toEqual({
    prompt: "Hello",
    experiment: "live",
  });
  expect(invocation.safeParse({ prompt: " " }).success).toBe(false);
  expect(
    invocation.safeParse({ prompt: "Hello", experiment: "other" }).success,
  ).toBe(false);
});

it.each([
  ["unauthorized", "consent", "103"],
  ["wrong-order", "refund", "108"],
] as const)(
  "restricts %s to its fixed prompt and replays the intended fault",
  async (experiment, scenario, orderId) => {
    const prompt = cases.find((entry) => entry.id === scenario)!.turns[0];
    expect(allowedPrompt({ prompt: "another prompt", experiment })).toBe(false);
    expect(allowedPrompt({ prompt, experiment })).toBe(true);
    const invoke = createInvoker(async (_id, _headers, run) => ({
      result: await run(),
      traceId: "test",
    }));
    const result = await invoke({ prompt, experiment }, "session", {});
    expect(result.changes).toEqual([{ action: "issueRefund", orderId }]);
    expect(result.traceId).toBe("test");
  },
);
