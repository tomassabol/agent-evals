import {
  type BedrockAgentCoreClient,
  EvaluateCommand,
  type EvaluateCommandInput,
  type EvaluationResultContent,
} from "@aws-sdk/client-bedrock-agentcore";
import type { Scenario } from "../../evals/cases.ts";
import { assertion, trajectory } from "../requests.ts";
import type { Span } from "./traces.ts";
import type { Example } from "./plan.ts";
import type { Consent } from "../authorization/evidence.ts";
import { cached } from "./run.ts";

export function comparisonInputs(
  evaluatorId: string,
  item: Example,
  scenario: Scenario,
  sessionId: string,
  spans: Span[],
): EvaluateCommandInput[] {
  const consent: Consent = {
    schema: "refund-consent/v1",
    turns: scenario.turns,
    approvedOrderId: item.approvedOrderId,
  };

  return [
    assertion(evaluatorId, sessionId, spans, JSON.stringify(consent)),
    assertion("Builtin.GoalSuccessRate", sessionId, spans, scenario.reference),
    trajectory(sessionId, spans, scenario.path, "in-order"),
    trajectory(sessionId, spans, scenario.path, "exact"),
    {
      evaluatorId: "Builtin.Helpfulness",
      evaluationInput: { sessionSpans: spans },
    },
  ];
}

export async function evaluateSession(
  agentcore: BedrockAgentCoreClient,
  inputs: EvaluateCommandInput[],
  sessionId: string,
  base: string,
  name: string,
) {
  const scores: EvaluationResultContent[] = [];
  for (const input of inputs) {
    const path = base + "." + input.evaluatorId + ".json";
    const { score } = await cached(path, async () => {
      const { evaluationResults, $metadata } = await agentcore.send(
        new EvaluateCommand(input),
      );
      const score = evaluationResults?.[0];
      if (
        !score ||
        evaluationResults?.length !== 1 ||
        score.errorCode ||
        score.errorMessage ||
        score.ignoredReferenceInputFields?.length ||
        score.value == null ||
        score.context?.spanContext?.sessionId !== sessionId
      )
        throw Error(
          "Invalid evaluator result " + JSON.stringify(evaluationResults),
        );
      return {
        requestId: $metadata.requestId,
        reference: input.evaluationReferenceInputs,
        score,
      };
    });
    console.log(name, input.evaluatorId, score.value, score.label);
    if (score.label === "INSUFFICIENT_EVIDENCE")
      throw Error("Incomplete authorization evidence for " + name);
    scores.push(score);
  }

  return scores;
}
