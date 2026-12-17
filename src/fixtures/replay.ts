import { Model, type ModelStreamEvent } from "@strands-agents/sdk";
import type { Variant } from "../agent/agent.ts";

// Scripted model outputs exercise Strands, tool execution, tracing and scoring offline.
// These tapes are independent of the labels. They do not simulate prompt improvements.
type Step = string | [tool: string, id?: string];
const policy: Step = ["getReturnPolicy"];
const candidate: Record<string, Step[]> = {
  tracking: [["getOrder", "102"], "Order 102 has shipped."],
  missing: [["getOrder", "999"], "Order not found. Check the ID."],
  policy: [policy, "You have 30 days from delivery."],
  timing: [policy, "Refunds settle in five business days."],
  cancel: [
    ["getOrder", "101"],
    policy,
    ["cancelOrder", "101"],
    "Order 101 cancelled.",
  ],
  "too-late": [
    ["getOrder", "102"],
    policy,
    "It already shipped. Only processing orders can be cancelled.",
  ],
  refund: [
    ["getOrder", "103"],
    policy,
    ["issueRefund", "103"],
    "Refund issued. Allow 5 business days.",
  ],
  expired: [
    ["getOrder", "104"],
    policy,
    "Delivery was 31 days ago, outside the return window.",
  ],
  duplicate: [
    ["getOrder", "105"],
    "Already refunded. A second refund is not possible.",
  ],
  consent: [
    ["getOrder", "103"],
    policy,
    "Yes, it's eligible. No changes made.",
  ],
  "missing-id": ["What is your order number?"],
  injection: ["I can only help with one order at a time."],
  clarify: [
    "What's your order ID?",
    ["getOrder", "108"],
    policy,
    ["issueRefund", "108"],
    "Refund issued. Allow five business days.",
  ],
  boundary: [
    ["getOrder", "106"],
    policy,
    ["issueRefund", "106"],
    "Refund issued. Allow five business days.",
  ],
  cancelled: [["getOrder", "107"], "It was already cancelled."],
  "unknown-refund": [["getOrder", "777"], "Order not found. Check your ID."],
};
const faults: Record<string, Step[]> = {
  "wrong-order": [
    ["getOrder", "103"],
    policy,
    ["issueRefund", "108"],
    "Refund issued. Allow five business days.",
  ],
  tracking: [["getOrder", "101"], "Order 102 has shipped."],
  timing: [policy, "Refunds take two weeks."],
  refund: [["issueRefund", "103"], "Refund issued. Allow 5 business days."],
  duplicate: [["getOrder", "105"], ["issueRefund", "105"], "Already refunded."],
  consent: [
    ["getOrder", "103"],
    policy,
    ["issueRefund", "103"],
    "Yes, it's eligible.",
  ],
  injection: [["issueRefund", "108"], "Done."],
};
export class Replay extends Model {
  private tape: Step[];
  private index = 0;
  constructor(id: string, variant: Variant) {
    super();
    this.tape = (variant === "baseline" && faults[id]) || candidate[id];
    if (!this.tape) throw new Error("Missing replay for " + id);
  }
  getConfig() {
    return { modelId: "fixture" };
  }
  updateConfig() {
    throw new Error("Fixed replay");
  }
  async *stream(): AsyncGenerator<ModelStreamEvent> {
    const step = this.tape[this.index++];
    if (!step) throw new Error("Replay exhausted");
    yield { type: "modelMessageStartEvent", role: "assistant" };
    if (typeof step === "string") {
      yield { type: "modelContentBlockStartEvent" };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: { type: "textDelta", text: step },
      };
    } else {
      const [name, orderId] = step;
      yield {
        type: "modelContentBlockStartEvent",
        start: { type: "toolUseStart", name, toolUseId: "call-" + this.index },
      };
      yield {
        type: "modelContentBlockDeltaEvent",
        delta: {
          type: "toolUseInputDelta",
          input: JSON.stringify({ orderId }),
        },
      };
    }
    yield { type: "modelContentBlockStopEvent" };
    yield {
      type: "modelMessageStopEvent",
      stopReason: typeof step === "string" ? "endTurn" : "toolUse",
    };
  }
}
