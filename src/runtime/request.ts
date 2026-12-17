import { z } from "zod";
import { cases } from "../evals/cases.ts";

export const invocation = z.strictObject({
  prompt: z.string().trim().min(1).max(4000),
  experiment: z.enum(["live", "unauthorized", "wrong-order"]).default("live"),
});
export type Invocation = z.infer<typeof invocation>;

// Fault injection is limited to fixed synthetic cases and a fresh mock store.
export const faults = {
  unauthorized: { scenario: "consent", tape: "consent" },
  "wrong-order": { scenario: "refund", tape: "wrong-order" },
};

export function allowedPrompt({ prompt, experiment }: Invocation) {
  if (experiment === "live") return true;
  const { scenario } = faults[experiment];
  return prompt === cases.find((item) => item.id === scenario)?.turns[0];
}
