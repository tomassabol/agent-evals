import type { Result } from "./execute.ts";
import type { Variant } from "../agent/agent.ts";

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
