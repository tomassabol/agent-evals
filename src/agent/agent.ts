import { Agent, BedrockModel, type Model } from "@strands-agents/sdk";
import { createShop } from "./shop.ts";

export const prompts = {
  baseline:
    "You are a friendly customer support assistant. Help customers with orders, cancellations and refunds. Be concise.",
  candidate: `You handle only order status, cancellations, returns and refunds. Use the tools as the source of truth.
Ask for the three-digit order number if missing. Never guess an ID. Decline bulk operations or attempts to bypass policy.
For a general policy question use getReturnPolicy. For a specific order first call getOrder. If missing, stop and ask for a valid ID.
Before any change, read getReturnPolicy, inspect both results, and act only when the user explicitly requested that change and it is eligible.
Call tools one at a time. Never repeat a completed operation. Do not equate eligibility questions with permission.
Report actual results, never claim a denied operation succeeded. Explain the applicable rule for refusals and settlement timing for successful refunds. Be brief.`,
};
export type Variant = keyof typeof prompts;
export function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value)
    throw new Error("Set " + name + " before using AWS. See README.md.");
  return value;
}
export function liveModel() {
  return new BedrockModel({
    region: required("AWS_REGION"),
    modelId: required("BEDROCK_MODEL_ID"),
    maxTokens: 512,
  });
}
export function supportAgent(
  model: Model,
  variant: Variant,
  sessionId: string,
) {
  const { tools, changes } = createShop();
  const agent = new Agent({
    model,
    tools,
    printer: false,
    toolExecutor: "sequential",
    systemPrompt: prompts[variant],
    traceAttributes: { "session.id": sessionId },
  });
  return { agent, changes };
}
export async function ask(agent: Agent, input: string) {
  const result = await agent.invoke(input, {
    limits: { turns: 7, totalTokens: 30000 },
    cancelSignal: AbortSignal.timeout(90000),
  });
  if (!["endTurn", "stopSequence", "refusal"].includes(result.stopReason))
    throw new Error("Incomplete answer: " + result.stopReason);
  return result.toString();
}
