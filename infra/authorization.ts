import { App } from "aws-cdk-lib";
import { mkdirSync } from "node:fs";
import { AuthorizationStack } from "./stacks/authorization-stack.ts";

mkdirSync("reports", { recursive: true });
new AuthorizationStack(new App(), "AgentEvalsAuthorization");
