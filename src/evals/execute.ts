import { randomUUID } from "node:crypto";
import { liveModel, ask, supportAgent, type Variant } from "../agent/agent.ts";
import { Replay } from "../fixtures/replay.ts";
import type { Scenario } from "./cases.ts";
import { score, type Call } from "./score.ts";
import { collect } from "./trace.ts";

export type Mode = "fixture" | "live";
export async function execute(
  s: Scenario,
  variant: Variant,
  mode: Mode,
  trial: number,
) {
  const sessionId = randomUUID();
  const model = mode === "fixture" ? new Replay(s.id, variant) : liveModel();
  const { agent, changes } = supportAgent(model, variant, sessionId);
  const started = performance.now();
  const answers: string[] = [];
  const calls: Call[] = [];
  for (const [turn, input] of s.turns.entries()) {
    const start = agent.messages.length;
    answers.push(await ask(agent, input));
    for (const [index, message] of agent.messages.slice(start).entries()) {
      for (const block of message.content)
        if (block.type === "toolUseBlock") {
          calls.push({
            turn,
            step: start + index,
            name: block.name,
            input: block.input,
          });
        }
    }
  }
  const elapsedMs = Math.round(performance.now() - started);
  const spans = await collect(sessionId);
  const result = {
    id: s.id,
    sessionId,
    category: s.category,
    variant,
    trial,
    turns: s.turns,
    answers,
    reference: s.reference,
    path: s.path,
    calls,
    changes,
    elapsedMs,
    usage: agent.metrics.accumulatedUsage,
    ...score(s, calls, changes, answers),
  };
  return { result, spans };
}
export type Result = Awaited<ReturnType<typeof execute>>["result"];
