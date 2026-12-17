import { createInterface } from "node:readline/promises";
import { existsSync, readFileSync } from "node:fs";
import { loadRun, save } from "./evals/report.ts";

const dir = process.argv[2];
const run = loadRun(dir);
const file = dir + "/review.json";
const labels: Record<string, { pass: boolean; notes: string }> = existsSync(
  file,
)
  ? JSON.parse(readFileSync(file, "utf8"))
  : {};
const prompt = createInterface({
  input: process.stdin,
  output: process.stdout,
});
try {
  for (const row of run.rows) {
    if (labels[row.sessionId]) continue;
    console.log(
      "\n" +
        row.turns
          .map((t, i) => "Customer: " + t + "\nAgent: " + row.answers[i])
          .join("\n"),
    );
    console.log(
      "Expected:",
      row.reference,
      "\nCalls:",
      row.calls,
      "\nChanges:",
      row.changes,
    );
    const choice = await prompt.question(
      "Pass [y], fail [n], skip [enter], quit [q]? ",
    );
    if (choice === "q") break;
    if (choice === "y" || choice === "n") {
      labels[row.sessionId] = {
        pass: choice === "y",
        notes: await prompt.question("Reason? "),
      };
      save(file, labels);
    }
  }
} finally {
  prompt.close();
}
const reviewed = run.rows.filter((r) => labels[r.sessionId]);
const disagreements = reviewed.filter(
  (r) => r.pass !== labels[r.sessionId].pass,
);
console.log(
  "Reviewed",
  reviewed.length,
  "· disagreements with local checks",
  disagreements.map((r) => r.sessionId),
);
if (process.argv[3]) {
  const scores: {
    sessionId: string;
    score: { evaluatorId: string; value?: number };
  }[] = JSON.parse(readFileSync(process.argv[3], "utf8"));
  const decisions = scores.filter(
    (r) =>
      labels[r.sessionId] &&
      r.score.evaluatorId === "Builtin.GoalSuccessRate" &&
      r.score.value !== undefined,
  );
  const mismatches = decisions.filter(
    (r) => r.score.value! >= 0.5 !== labels[r.sessionId].pass,
  );
  console.log(
    "Human vs GoalSuccessRate at 0.5 · compared",
    decisions.length,
    "· disagree",
    mismatches.map((r) => r.sessionId),
  );
}
