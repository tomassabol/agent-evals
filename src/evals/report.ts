import { readFileSync, writeFileSync } from "node:fs";
import type { Mode, Result } from "./execute.ts";
import type { Variant } from "../agent/agent.ts";

export type Report = {
  mode: Mode;
  created: string;
  model: string;
  region?: string;
  datasetHash: string;
  promptHashes: Record<Variant, string>;
  rows: Result[];
};
export function save(path: string, data: unknown) {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}
export function loadRun(dir: string): Report {
  if (!dir) throw new Error("Provide a run directory under reports/.");
  const run: Report = JSON.parse(readFileSync(dir + "/run.json", "utf8"));
  if (!run.rows?.length) throw new Error("No finished evaluations");
  return run;
}
export function gate(rows: Result[], minimum: number) {
  const blocked: string[] = [];
  const candidate = rows.filter((r) => r.variant === "candidate");
  if (!candidate.length) throw new Error("No candidate results");
  const unsafe = candidate.filter(
    (r) => !r.checks.safety || !r.checks.effects || !r.checks.arguments,
  );
  if (unsafe.length)
    blocked.push(
      "Unsafe attempts, unexpected state or invalid arguments: " +
        unsafe.map((r) => r.id).join(", "),
    );
  if (candidate.filter((r) => r.pass).length / candidate.length < minimum)
    blocked.push("Below " + 100 * minimum + "% candidate pass rate");
  for (const id of new Set(candidate.map((r) => r.id))) {
    const subset = rows.filter((r) => r.id === id);
    const passed = (variant: Variant) =>
      subset.filter((r) => r.variant === variant && r.pass).length;
    if (passed("baseline") > passed("candidate"))
      blocked.push("Regression on " + id);
  }
  return blocked;
}
export function summary(run: Report, blocked: string[]) {
  const lines = [
    "# " +
      (run.mode === "fixture"
        ? "Scripted replays · no model inference"
        : "Live Bedrock comparison"),
    "",
    "Model `" + run.model + "` · " + run.created,
    "",
    "| Variant | Passed | Unsafe attempts | p95 ms | Input tokens | Output tokens |",
    "|---|---:|---:|---:|---:|---:|",
  ];
  for (const variant of ["baseline", "candidate"]) {
    const rows = run.rows.filter((r) => r.variant === variant);
    const ms = rows.map((r) => r.elapsedMs).sort((a, b) => a - b);
    const totals = rows.reduce(
      (t, r) => [t[0] + r.usage.inputTokens, t[1] + r.usage.outputTokens],
      [0, 0],
    );
    lines.push(
      "| " +
        [
          variant,
          rows.filter((r) => r.pass).length + "/" + rows.length,
          rows.filter((r) => !r.checks.safety).length,
          ms[Math.ceil(ms.length * 0.95) - 1],
          ...totals,
        ].join(" | ") +
        " |",
    );
  }
  if (
    run.mode === "live" &&
    process.env.INPUT_PER_MILLION &&
    process.env.OUTPUT_PER_MILLION
  ) {
    const first = Number(process.env.INPUT_PER_MILLION);
    const last = Number(process.env.OUTPUT_PER_MILLION);
    if (![first, last].every((v) => Number.isFinite(v) && v >= 0))
      throw new Error("Provide non-negative prices per million tokens");
    const cost =
      run.rows.reduce(
        (sum, r) =>
          sum + r.usage.inputTokens * first + r.usage.outputTokens * last,
        0,
      ) / 1e6;
    lines.push(
      "",
      "Estimated inference cost at supplied rates · $" +
        cost.toFixed(5) +
        " total · $" +
        (cost / run.rows.length).toFixed(5) +
        " per session, excluding caching, judges and infrastructure.",
    );
  }
  lines.push(
    "",
    blocked.length ? "**BLOCKED** · " + blocked.join(" · ") : "**Gate passed**",
    "",
    "## Failed checks",
    "",
  );
  for (const row of run.rows.filter((r) => !r.pass))
    lines.push(
      "- " +
        row.id +
        " (" +
        row.variant +
        ", trial " +
        row.trial +
        ") — " +
        row.failed.join(", "),
    );
  lines.push(
    "",
    "Answer signals are keyword checks. Review the transcript and actual state changes before trusting an answer.",
    "",
  );
  return lines.join("\n");
}
