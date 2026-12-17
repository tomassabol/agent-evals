import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  BedrockAgentCoreClient,
  InvokeAgentRuntimeCommand,
} from "@aws-sdk/client-bedrock-agentcore";
import { required } from "../agent/agent.ts";
const prompt = process.argv.slice(2).join(" ");
if (!prompt) throw new Error("Provide a support request.");
const { RuntimeArn } = JSON.parse(
  readFileSync("reports/stack.json", "utf8"),
).AgentEvals;
if (!RuntimeArn) throw new Error("Deploy with -c runtimeModel=... first.");
const client = new BedrockAgentCoreClient({ region: required("AWS_REGION") });
const { response } = await client.send(
  new InvokeAgentRuntimeCommand({
    agentRuntimeArn: RuntimeArn,
    runtimeSessionId: randomUUID(),
    payload: Buffer.from(JSON.stringify({ prompt })),
    contentType: "application/json",
    accept: "application/json",
  }),
);
console.log(await response?.transformToString());
