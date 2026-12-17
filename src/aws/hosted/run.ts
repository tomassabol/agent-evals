import { mkdirSync, existsSync, readFileSync } from "node:fs";
import { save } from "../../evals/report.ts";
import { plan } from "./plan.ts";

function load<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8"));
}

export async function cached<T>(
  path: string,
  create: () => Promise<T>,
): Promise<T> {
  if (existsSync(path)) return load<T>(path);
  const value = await create();
  save(path, value);
  return value;
}

interface RuntimeOutputs {
  RuntimeArn: string;
  RuntimeVersion: string;
  TraceGroup: string;
}
interface AuthorizationOutputs {
  Region: string;
  EvaluatorId: string;
  ComparisonGroup: string;
  ComparisonStreamName: string;
}

export function startRun(dir = "reports/hosted-" + Date.now()) {
  const stack = load<{ AgentEvals: RuntimeOutputs }>(
    "reports/stack.json",
  ).AgentEvals;
  const auth = load<{ AgentEvalsAuthorization: AuthorizationOutputs }>(
    "reports/authorization-stack.json",
  ).AgentEvalsAuthorization;
  const region = auth.Region;
  if (
    !region ||
    !stack.RuntimeArn?.includes(":" + region + ":") ||
    !stack.TraceGroup ||
    !auth.EvaluatorId
  )
    throw Error("Deploy both stacks in one Region first");
  if (!/^reports\/hosted-\d+$/.test(dir))
    throw Error("Optional argument must be a hosted run directory");
  mkdirSync(dir, { recursive: true });
  console.log("Hosted comparison", dir);
  const metadata = {
    runtime: stack.RuntimeArn,
    version: stack.RuntimeVersion,
    evaluator: auth.EvaluatorId,
    plan,
  };
  if (
    existsSync(dir + "/deployment.json") &&
    JSON.stringify(load(dir + "/deployment.json")) !== JSON.stringify(metadata)
  )
    throw Error("Deployment changed. Start a fresh comparison.");
  save(dir + "/deployment.json", metadata);

  return { dir, region, stack, auth };
}
export type HostedRun = ReturnType<typeof startRun>;
