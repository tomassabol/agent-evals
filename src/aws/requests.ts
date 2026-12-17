import type {
  EvaluateCommandInput,
  EvaluationInput,
} from "@aws-sdk/client-bedrock-agentcore";
import type { CreateEvaluationJobCommandInput } from "@aws-sdk/client-bedrock";
import type { Result } from "../evals/execute.ts";
import type { Report } from "../evals/report.ts";
import type { Variant } from "../agent/agent.ts";

export function evaluations(
  row: Result,
  sessionSpans: EvaluationInput.SessionSpansMember["sessionSpans"],
  custom?: string,
): EvaluateCommandInput[] {
  const { sessionId } = row;
  const context = { spanContext: { sessionId } };
  const evaluationInput = { sessionSpans };
  const requests: EvaluateCommandInput[] = [
    {
      evaluatorId: "Builtin.GoalSuccessRate",
      evaluationInput,
      evaluationReferenceInputs: [
        { context, assertions: [{ text: row.reference }] },
      ],
    },
  ];
  if (row.path.length)
    requests.push({
      evaluatorId: "Builtin.TrajectoryInOrderMatch",
      evaluationInput,
      evaluationReferenceInputs: [
        { context, expectedTrajectory: { toolNames: row.path } },
      ],
    });
  if (custom) requests.push({ evaluatorId: custom, evaluationInput });
  return requests;
}

export function dataset(report: Report, variant: Variant) {
  const rows = report.rows.filter((r) => r.variant === variant);
  if (!rows.length) throw new Error("Missing " + variant + " rows");
  return (
    rows
      .map((row) =>
        JSON.stringify({
          prompt: row.turns
            .map(
              (t, i) =>
                "Customer: " +
                t +
                (i < row.turns.length - 1
                  ? "\nAssistant: " + row.answers[i]
                  : ""),
            )
            .join("\n"),
          referenceResponse: row.reference,
          category: row.category,
          modelResponses: [
            {
              response: row.answers.at(-1),
              modelIdentifier: "support-" + variant,
            },
          ],
        }),
      )
      .join("\n") + "\n"
  );
}

export function judgeJob(
  name: string,
  bucket: string,
  roleArn: string,
  judge: string,
  variant: Variant,
): CreateEvaluationJobCommandInput {
  return {
    jobName: name,
    roleArn,
    applicationType: "ModelEvaluation",
    inferenceConfig: {
      models: [
        {
          precomputedInferenceSource: {
            inferenceSourceIdentifier: "support-" + variant,
          },
        },
      ],
    },
    evaluationConfig: {
      automated: {
        datasetMetricConfigs: [
          {
            taskType: "Generation",
            dataset: {
              name: "support-" + variant,
              datasetLocation: {
                s3Uri: "s3://" + bucket + "/input/" + name + ".jsonl",
              },
            },
            metricNames: ["Builtin.Correctness", "Builtin.Completeness"],
          },
        ],
        evaluatorModelConfig: {
          bedrockEvaluatorModels: [{ modelIdentifier: judge }],
        },
      },
    },
    outputDataConfig: { s3Uri: "s3://" + bucket + "/output/" + name + "/" },
  };
}
