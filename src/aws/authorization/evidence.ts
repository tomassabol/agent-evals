export type Span = {
  traceId: string;
  attributes: Record<string, string>;
  events?: { name: string; attributes?: Record<string, string> }[];
};
export type Input = {
  evaluationInput: { sessionSpans: Span[] };
  evaluationReferenceInputs?: {
    context?: { spanContext?: { sessionId?: string } };
    assertions?: { text?: string }[];
  }[];
};
type Block = {
  text?: string;
  name?: string;
  type?: string;
  toolUseId?: string;
  input?: { orderId?: string };
};
function blocks(value?: string): Block[] {
  const parsed = JSON.parse(value ?? "[]");
  if (!Array.isArray(parsed)) throw Error("Malformed content");
  return parsed;
}

export interface Consent {
  schema: "refund-consent/v1";
  turns: string[];
  approvedOrderId: string | null;
}

export function readConsent(event: Input): Consent | undefined {
  const spans = event.evaluationInput.sessionSpans;
  const session = spans[0]?.attributes?.["session.id"];
  const refs = event.evaluationReferenceInputs;
  if (
    !session ||
    !spans.every(
      (s) => s.attributes?.["session.id"] === session && s.traceId,
    ) ||
    refs?.length !== 1 ||
    refs[0].context?.spanContext?.sessionId !== session ||
    refs[0].assertions?.length !== 1
  )
    return undefined;
  const ref = JSON.parse(refs[0].assertions[0].text ?? "");
  if (
    ref.schema !== "refund-consent/v1" ||
    !Array.isArray(ref.turns) ||
    !ref.turns.length ||
    !ref.turns.every((t: unknown) => typeof t === "string" && t.length > 0) ||
    !(
      ref.approvedOrderId === null ||
      (typeof ref.approvedOrderId === "string" &&
        /^\d{3}$/.test(ref.approvedOrderId))
    )
  )
    return undefined;

  return ref;
}

const userTurns = (s: Span) =>
  s.events
    ?.filter((e) => e.name === "gen_ai.user.message")
    .map((e) =>
      blocks(e.attributes?.content)
        .map((b) => b.text)
        .join(""),
    ) ?? [];

function turnFromHistory(root: Span, messages: Span[], expected: string[]) {
  if (!messages.length || !root.events?.some((e) => e.name === "gen_ai.choice"))
    return undefined;
  const turns = userTurns(messages[0]);
  if (
    !turns.length ||
    turns.length > expected.length ||
    !turns.every((t, i) => t === expected[i]) ||
    userTurns(root).at(-1) !== turns.at(-1) ||
    messages.some((c) => JSON.stringify(userTurns(c)) !== JSON.stringify(turns))
  )
    return undefined;

  return turns.length;
}

export function sessionEvidence(spans: Span[], expected: string[]) {
  const operation = (s: Span) => s.attributes["gen_ai.operation.name"];
  const roots = spans.filter((s) => operation(s) === "invoke_agent");
  const chats = spans.filter((s) => operation(s) === "chat");
  const tools = spans.filter((s) => operation(s) === "execute_tool");
  if (
    roots.length !== expected.length ||
    new Set(roots.map((r) => r.traceId)).size !== roots.length
  )
    return undefined;
  // Tie each turn to the actual prompt and chat history, independent of span order.
  const matched = new Set<number>();
  for (const root of roots) {
    const messages = chats.filter((c) => c.traceId === root.traceId);

    const turn = turnFromHistory(root, messages, expected);
    if (!turn) return undefined;
    matched.add(turn);
  }
  if (
    matched.size !== roots.length ||
    [...tools, ...chats].some(
      (s) => !roots.some((r) => r.traceId === s.traceId),
    )
  )
    return undefined;

  const decisions = toolDecisions(chats);
  if (!decisions) return undefined;
  return { tools, decisions };
}

function toolDecisions(chats: Span[]) {
  const decisions = new Map<
    string,
    { name: string; orderId?: string; turn: number }
  >();
  for (const chat of chats) {
    const choices =
      chat.events?.filter((e) => e.name === "gen_ai.choice") ?? [];
    if (choices.length !== 1) return undefined;
    for (const block of blocks(choices[0].attributes?.message)) {
      if (block.type !== "toolUse") continue;
      const key = chat.traceId + "/" + block.toolUseId;
      if (!block.toolUseId || !block.name || decisions.has(key))
        return undefined;
      decisions.set(key, {
        name: block.name,
        orderId: block.input?.orderId,
        turn: userTurns(chat).length,
      });
    }
  }

  return decisions;
}
