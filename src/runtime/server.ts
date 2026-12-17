import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
} from "node:http";
import { randomUUID } from "node:crypto";

import { allowedPrompt, invocation, type Invocation } from "./request.ts";

type Invoke = (
  input: Invocation,
  sessionId: string,
  headers: IncomingHttpHeaders,
) => Promise<unknown>;

async function parse(req: IncomingMessage) {
  let text = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    text += part;
    if (text.length > 16384) throw new Error("Too large");
  }

  return invocation.parse(JSON.parse(text));
}

export function createRuntimeServer(invoke: Invoke) {
  let busy = false;
  return createServer(async (req, res) => {
    const send = (status: number, data: unknown) =>
      res
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify(data));
    if (req.method === "GET" && req.url === "/ping")
      return send(200, {
        status: busy ? "HealthyBusy" : "Healthy",
        time_of_last_update: Math.floor(Date.now() / 1000),
      });
    if (req.method !== "POST" || req.url !== "/invocations")
      return send(404, { error: "Use POST /invocations" });
    if (busy) return send(429, { error: "One lab request at a time" });
    busy = true;
    try {
      const input = await parse(req).catch(() => null);
      if (!input)
        return send(400, { error: "Expected a prompt of 1–4000 characters" });
      const sessionId = String(
        req.headers["x-amzn-bedrock-agentcore-runtime-session-id"] ||
          randomUUID(),
      );

      if (!allowedPrompt(input))
        return send(400, { error: "Use the fixed lab prompt" });
      return send(200, await invoke(input, sessionId, req.headers));
    } catch (error) {
      console.error(
        error instanceof Error
          ? { name: error.name, message: error.message.slice(0, 240) }
          : "Runtime error",
      );
      return send(500, { error: "Check model access and trace delivery" });
    } finally {
      busy = false;
    }
  });
}
