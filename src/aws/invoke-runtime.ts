import {
  type BedrockAgentCoreClient,
  InvokeAgentRuntimeCommand,
} from "@aws-sdk/client-bedrock-agentcore";
import type { Invocation } from "../runtime/request.ts";

export async function invokeRuntime(
  client: BedrockAgentCoreClient,
  runtimeArn: string,
  sessionId: string,
  request: { prompt: string; experiment?: Invocation["experiment"] },
) {
  const output = await client.send(
    new InvokeAgentRuntimeCommand({
      agentRuntimeArn: runtimeArn,
      runtimeSessionId: sessionId,
      contentType: "application/json",
      accept: "application/json",
      payload: Buffer.from(JSON.stringify(request)),
    }),
  );

  return output.response?.transformToString();
}
