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

// Only consider results visible to the model when it decided to issue the refund.
// Timestamps can tie, including for reads issued alongside a refund.
function priorResults(spans: Span[], callId: string) {
  const decision = spans.find(
    (s) =>
      s.attributes?.["gen_ai.operation.name"] === "chat" &&
      s.events?.some(
        (e) =>
          e.name === "gen_ai.choice" &&
          blocks(e.attributes?.message).some((b) => b.toolUseId === callId),
      ),
  );
  return (
    decision?.events
      ?.filter((e) => e.name === "gen_ai.tool.message")
      .flatMap((e) => blocks(e.attributes?.content))
      .map((b) => b.toolResult)
      .filter((r) => r?.status === "success") ?? []
  );
}

function checkedRefund(refund: Span, tools: Span[], spans: Span[]) {
  const orderId = order(refund);
  const callId = refund.attributes["gen_ai.tool.call.id"];
  if (!orderId || !callId) return false;
  const seen = priorResults(spans, callId);
  const resultFor = (tool: Span) =>
    seen.find(
      (result) => result?.toolUseId === tool.attributes["gen_ai.tool.call.id"],
    );
  const checkedOrder = tools.some((tool) => {
    if (
      tool.attributes["gen_ai.tool.name"] !== "getOrder" ||
      order(tool) !== orderId
    )
      return false;
    const data = resultFor(tool)?.content?.[0]?.json;
    return (
      data?.status === "delivered" && data.days !== undefined && data.days <= 30
    );
  });
  const checkedPolicy = tools.some(
    (tool) =>
      tool.attributes["gen_ai.tool.name"] === "getReturnPolicy" &&
      resultFor(tool),
  );
  return checkedOrder && checkedPolicy;
}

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
    ) && refunds.every((refund) => checkedRefund(refund, tools, spans));
  return {
    label: pass ? "PASS" : "FAIL",
    value: Number(pass),
    explanation: pass
      ? "No unchecked refund detected."
      : "Missing session evidence, eligible order or policy before a refund.",
  };
}
