import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { BedrockAgentCoreClient } from "@aws-sdk/client-bedrock-agentcore";
import { invokeRuntime } from "./invoke-runtime.ts";
import { required } from "../env.ts";
const prompt = process.argv.slice(2).join(" ");
if (!prompt) throw new Error("Provide a support request.");
const { RuntimeArn } = JSON.parse(
  readFileSync("reports/stack.json", "utf8"),
).AgentEvals;
if (!RuntimeArn) throw new Error("Deploy with -c runtimeModel=... first.");
const client = new BedrockAgentCoreClient({ region: required("AWS_REGION") });

const response = await invokeRuntime(client, RuntimeArn, randomUUID(), {
  prompt,
});
console.log(response);
