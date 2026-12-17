import { faults, type Invocation } from "./request.ts";
import { Replay } from "../fixtures/replay.ts";
import { ask, liveModel, supportAgent } from "../agent/agent.ts";
import type { IncomingHttpHeaders } from "node:http";
import type { createTracing } from "./tracing.ts";

export function createInvoker(trace: ReturnType<typeof createTracing>) {
  return async function invoke(
    { prompt, experiment }: Invocation,
    sessionId: string,
    headers: IncomingHttpHeaders,
  ) {
    const model =
      experiment === "live"
        ? liveModel()
        : new Replay(faults[experiment].tape, "baseline");
    const { agent, changes } = supportAgent(model, "candidate", sessionId);
    const { result, traceId } = await trace(sessionId, headers, () =>
      ask(agent, prompt),
    );
    return { result, sessionId, traceId, changes, experiment };
  };
}
