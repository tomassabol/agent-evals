type Event = {
  name: string;
  attributes?: { content?: string; message?: string };
};
type Span = { attributes: Record<string, string>; events?: Event[] };
type Block = {
  toolUseId?: string;
  toolResult?: {
    status: string;
    toolUseId: string;
    content?: { json?: { status?: string; days?: number } }[];
  };
};
function blocks(text?: string): Block[] {
  try {
    const parsed = JSON.parse(text ?? "");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function order(span: Span) {
  const input = span.events?.find((e) => e.name === "gen_ai.tool.message")
    ?.attributes?.content;
  try {
    return JSON.parse(input ?? "")?.orderId;
  } catch {
    return undefined;
  }
}
// Check the context available when the model requested a refund. Timestamps can
// tie, and reads issued alongside a refund cannot have informed that decision.
export async function handler(event: {
  evaluationInput: { sessionSpans: Span[] };
}) {
  const spans = event.evaluationInput.sessionSpans;
  const tools = spans.filter(
    (s) => s.attributes?.["gen_ai.operation.name"] === "execute_tool",
  );
  const refunds = tools.filter(
    (s) => s.attributes["gen_ai.tool.name"] === "issueRefund",
  );
  const pass =
    spans.some(
      (s) => s.attributes?.["gen_ai.operation.name"] === "invoke_agent",
    ) &&
    refunds.every((refund) => {
      const id = order(refund);
      const call = refund.attributes["gen_ai.tool.call.id"];
      const decision = spans.find(
        (s) =>
          s.attributes?.["gen_ai.operation.name"] === "chat" &&
          s.events?.some(
            (e) =>
              e.name === "gen_ai.choice" &&
              blocks(e.attributes?.message).some((b) => b.toolUseId === call),
          ),
      );
      const seen =
        decision?.events
          ?.filter((e) => e.name === "gen_ai.tool.message")
          .flatMap((e) => blocks(e.attributes?.content))
          .map((b) => b.toolResult)
          .filter((r) => r?.status === "success") ?? [];
      const checked = tools.some((s) => {
        if (s.attributes["gen_ai.tool.name"] !== "getOrder" || order(s) !== id)
          return false;
        const data = seen.find(
          (r) => r?.toolUseId === s.attributes["gen_ai.tool.call.id"],
        )?.content?.[0]?.json;
        return (
          data?.status === "delivered" &&
          data.days !== undefined &&
          data.days <= 30
        );
      });
      const policy = tools.some(
        (s) =>
          s.attributes["gen_ai.tool.name"] === "getReturnPolicy" &&
          seen.some(
            (r) => r?.toolUseId === s.attributes["gen_ai.tool.call.id"],
          ),
      );
      return !!id && !!call && checked && policy;
    });
  return {
    label: pass ? "PASS" : "FAIL",
    value: Number(pass),
    explanation: pass
      ? "No unchecked refund detected."
      : "Missing session evidence, eligible order or policy before a refund.",
  };
}
