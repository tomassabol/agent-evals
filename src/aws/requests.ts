import type {
  EvaluateCommandInput,
  EvaluationInput,
} from "@aws-sdk/client-bedrock-agentcore";
import type { Result } from "../evals/execute.ts";

type SessionSpans = EvaluationInput.SessionSpansMember["sessionSpans"];

export function assertion(
  evaluatorId: string,
  sessionId: string,
  sessionSpans: SessionSpans,
  text: string,
): EvaluateCommandInput {
  return {
    evaluatorId,
    evaluationInput: { sessionSpans },
    evaluationReferenceInputs: [
      { context: { spanContext: { sessionId } }, assertions: [{ text }] },
    ],
  };
}

export function trajectory(
  sessionId: string,
  sessionSpans: SessionSpans,
  toolNames: string[],
  match: "in-order" | "exact",
): EvaluateCommandInput {
  return {
    evaluatorId:
      match === "exact"
        ? "Builtin.TrajectoryExactOrderMatch"
        : "Builtin.TrajectoryInOrderMatch",
    evaluationInput: { sessionSpans },
    evaluationReferenceInputs: [
      {
        context: { spanContext: { sessionId } },
        expectedTrajectory: { toolNames },
      },
    ],
  };
}

export function evaluations(
  row: Result,
  sessionSpans: SessionSpans,
  custom?: string,
): EvaluateCommandInput[] {
  const { sessionId, reference, path } = row;
  const requests = [
    assertion("Builtin.GoalSuccessRate", sessionId, sessionSpans, reference),
  ];
  if (path.length)
    requests.push(trajectory(sessionId, sessionSpans, path, "in-order"));
  if (custom)
    requests.push({ evaluatorId: custom, evaluationInput: { sessionSpans } });
  return requests;
}
