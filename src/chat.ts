import { randomUUID } from "node:crypto";
import { ask, liveModel, supportAgent } from "./agent/agent.ts";
const input = process.argv.slice(2).join(" ");
if (!input) throw new Error('Try npm run agent -- "Refund order #103"');
const { agent, changes } = supportAgent(liveModel(), "candidate", randomUUID());
console.log(await ask(agent, input));
console.log("Mock changes", changes);
