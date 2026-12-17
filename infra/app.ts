import { App } from "aws-cdk-lib";
import { mkdirSync } from "node:fs";
import { AgentEvalsStack } from "./stacks/agent-evals-stack.ts";

mkdirSync("reports", { recursive: true });
const app = new App();
new AgentEvalsStack(app, "AgentEvals", {
  judge: app.node.tryGetContext("judge"),
  runtimeModel: app.node.tryGetContext("runtimeModel"),
  online: app.node.tryGetContext("online") === "true",
});
