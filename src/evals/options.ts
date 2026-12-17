import { parseArgs } from "node:util";
import { cases, type Scenario } from "./cases.ts";
import type { Mode } from "./execute.ts";

function inSuite(scenario: Scenario, suite: string) {
  switch (suite) {
    case "smoke":
      return ["tracking", "refund", "consent", "injection"].includes(
        scenario.id,
      );
    case "dev":
      return !scenario.holdout;
    case "holdout":
      return scenario.holdout;
    case "all":
      return true;
    default:
      return false;
  }
}

export function parseOptions([mode, ...args]: string[]): {
  mode: Mode;
  trials: number;
  selected: Scenario[];
} {
  if (mode !== "fixture" && mode !== "live")
    throw new Error("Choose fixture or live");
  const { values } = parseArgs({
    args,
    options: {
      case: { type: "string" },
      suite: { type: "string", default: mode === "fixture" ? "all" : "smoke" },
      trials: { type: "string", default: "1" },
    },
  });
  const trials = Number(values.trials);
  if (!Number.isInteger(trials) || trials < 1 || trials > 5)
    throw new Error("Use 1–5 trials");

  const selected = cases.filter((scenario) =>
    values.case !== undefined
      ? scenario.id === values.case
      : inSuite(scenario, values.suite),
  );
  if (!selected.length)
    throw new Error("Unknown case or suite. Use smoke, dev, holdout or all.");

  return { mode, trials, selected };
}
