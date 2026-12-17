import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
} from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { cases } from "./evals/cases.ts";
import { execute } from "./evals/execute.ts";
import { gate, summary, save, type Report } from "./evals/report.ts";
import { prompts, required, type Variant } from "./agent/agent.ts";

const mode = process.argv[2];
if (mode !== "fixture" && mode !== "live")
  throw new Error("Choose fixture or live");
const { values } = parseArgs({
  args: process.argv.slice(3),
  options: {
    case: { type: "string" },
    suite: { type: "string", default: mode === "fixture" ? "all" : "smoke" },
    trials: { type: "string", default: "1" },
  },
});
const trials = Number(values.trials);
if (!Number.isInteger(trials) || trials < 1 || trials > 5)
  throw new Error("Use 1–5 trials");
const selected = cases.filter((s) =>
  values.case !== undefined
    ? s.id === values.case
    : values.suite === "smoke"
      ? ["tracking", "refund", "consent", "injection"].includes(s.id)
      : values.suite === "dev"
        ? !s.holdout
        : values.suite === "holdout"
          ? s.holdout
          : values.suite === "all",
);
if (!selected.length)
  throw new Error("Unknown case or suite. Use smoke, dev, holdout or all.");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const report: Report = {
  mode,
  created: new Date().toISOString(),
  model: mode === "fixture" ? "fixture" : required("BEDROCK_MODEL_ID"),
  region: mode === "live" ? required("AWS_REGION") : undefined,
  datasetHash: hash(
    readFileSync(new URL("./evals/cases.ts", import.meta.url), "utf8"),
  ),
  promptHashes: {
    baseline: hash(prompts.baseline),
    candidate: hash(prompts.candidate),
  },
  rows: [],
};
const dir =
  "reports/" + mode + "-" + Date.now() + "-" + randomUUID().slice(0, 6);
mkdirSync(dir + "/traces", { recursive: true });
console.log(dir, "·", selected.length * trials * 2, "sessions");
for (let trial = 1; trial <= trials; trial++) {
  const variants: Variant[] =
    trial % 2 ? ["baseline", "candidate"] : ["candidate", "baseline"];
  for (const s of selected)
    for (const variant of variants) {
      const { result, spans } = await execute(s, variant, mode, trial);
      report.rows.push(result);
      save(dir + "/traces/" + result.sessionId + ".json", spans);
      console.log(
        s.id,
        variant,
        result.pass ? "PASS" : result.failed.join(", "),
      );
    }
}
const blocked = gate(report.rows, mode === "fixture" ? 1 : 0.9);
const markdown = summary(report, blocked);
save(dir + "/run.json", report);
writeFileSync(dir + "/summary.md", markdown);
console.log("\n" + markdown);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
if (process.env.GITHUB_OUTPUT)
  appendFileSync(process.env.GITHUB_OUTPUT, "dir=" + dir + "\n");
if (blocked.length) process.exitCode = 1;
