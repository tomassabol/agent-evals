# AWS lab

Everything in this guide that invokes a model, submits an evaluation, publishes a trace or deploys a stack can incur charges. Use a sandbox account with a budget alert. Use synthetic data only. Prompts, answers, and tool results are included in stored traces. Check the [AWS Regions for AgentCore](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-regions.html) and [Bedrock judge model availability](https://docs.aws.amazon.com/bedrock/latest/userguide/evaluation-judge.html) before selecting a Region. Cross-Region inference profiles can route data outside the source Region.

For a hosted-only experiment, go directly to the [refund authorization walkthrough](authorization.md). Sections 1 and 2 below run the agent on your computer. The saved spans in those sections are local files and do not appear in the Runtime console.

## 1. Compare two prompts

Sign in with your normal AWS profile. Set environment variables in the shell. The lab uses the standard AWS credential provider chain.

```sh
export AWS_PROFILE="<sandbox-profile>"
export AWS_REGION="<supported-region>"
export AWS_DEFAULT_REGION="$AWS_REGION"
export BEDROCK_MODEL_ID="<tool-capable-model-or-inference-profile>"
aws sts get-caller-identity
npm run agent -- "Is order 103 eligible for a refund? I'm only asking."
npm run eval:live -- --case consent
```

Use a model supporting Bedrock Converse streaming and tools. Grant `bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` on the selected model or profile and applicable destination models. A session is capped at seven model turns per user message, 512 output tokens per model call and 90 seconds per user message. A trial invokes both prompts. The four-case smoke suite runs eight sessions before judging. Start small.

```sh
npm run eval:live -- --suite smoke
npm run eval:live -- --suite dev --trials 3
npm run eval:live -- --suite holdout --trials 3
```

Change one thing in [the candidate prompt](../src/agent/agent.ts) at a time. Keep the model and dataset fixed. Repeated trials alternate which prompt goes first. Use `--suite all` for all 16 cases. For a cost estimate set `INPUT_PER_MILLION` and `OUTPUT_PER_MILLION` to your model's USD rates. The estimate omits caching, evaluation and infrastructure. Keep the printed run directory even when the candidate fails. Check the dataset and prompt hashes in `run.json`.

## 2. Score traces and review disagreements

```sh
RUN="reports/<printed-run-directory>"
npm run review -- "$RUN"
npm run eval:agentcore -- "$RUN"
npm run review -- "$RUN" "$RUN/<printed-agentcore-file>.json"
```

The review command saves each decision and resumes later. The second review compares overlapping human labels with the goal judge at a working cutoff of 0.5. Read the explanations for disagreements. Track false passes separately from false failures. A reviewer can consider side effects invisible to a judge.

[AgentCore Evaluate](https://docs.aws.amazon.com/bedrock-agentcore/latest/APIReference/API_Evaluate.html) receives saved Strands spans directly. This part needs no hosted runtime. It does send both variants to AWS, including when you select a fixture run. Grant `bedrock-agentcore:Evaluate` and the applicable [evaluator permissions](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/evaluations-prerequisites.html). The adapter requests [goal success with a session assertion and in-order trajectory matching](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/ground-truth-evaluations.html). The latter allows extra calls, so retain the local checks. Cases with no required calls skip the trajectory evaluator. Start with a single case. For larger asynchronous workloads explore [managed dataset evaluations](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/dataset-evaluations.html).

## 3. Evaluate final responses in Bedrock

The base [CDK stack](../infra/stacks/agent-evals-stack.ts) creates a private S3 bucket, an evaluation job role, a Node 24 Lambda and a custom AgentCore evaluator. Use a bootstrapped CDK environment. Review the synthesized IAM permissions, especially model access for cross-Region inference. The lab role permits multiple foundation models. Narrow the resources for a shared account.

```sh
npm run cdk:synth
npm run cdk:deploy
export JUDGE_MODEL_ID="<supported-bedrock-judge-model-or-profile>"
npm run eval:bedrock -- "$RUN" baseline
npm run eval:bedrock -- "$RUN" candidate
npm run eval:bedrock -- status "<job-arn>"
```

Use a different judge from the model being tested. The CLI reads `reports/stack.json`. The caller needs upload access under `input/`, Bedrock job creation and status access, and `iam:PassRole` for the job role. Each submission starts a new asynchronous job. Wait for completion and open the results under the printed S3 output prefix. The [JSONL format](https://docs.aws.amazon.com/bedrock/latest/userguide/model-evaluation-prompt-datasets-judge.html) uses one source per job. Compare correctness and completeness against the reference, especially on `tracking` and `consent`. The judge sees a conversation ending in the user prompt plus the final response. It cannot verify the actual order mutation.

## 4. Test your own evaluators

Set `CUSTOM_EVALUATOR_ID` to the `RefundEvaluatorId` output and rerun `npm run eval:agentcore -- "$RUN"`. Allow invocation of the output `RefundFunctionArn` for the evaluating identity. The [Lambda](../src/aws/refund-check.ts) checks the model's available tool results for the same eligible order and policy before any refund request. It deliberately tests a narrower question than consent. See the [code evaluator contract](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/code-based-evaluators.html).

To add an LLM rubric for denial explanations, deploy with `npm run cdk:deploy -- -c judge="$JUDGE_MODEL_ID"` and supply the resulting `JudgeEvaluatorId` instead. Unset `CUSTOM_EVALUATOR_ID` when done. Include every desired context flag each time you deploy this stack. Omitting an earlier optional flag removes that feature.

## 5. Sample a deployed agent

Use Docker with ARM64 support and enable [CloudWatch Transaction Search and trace delivery](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/supported-frameworks-telemetry.html) for the account and Region. This is a separate account setting. The stack does not enable it. The image uses Node 24 and manually exports Strands spans through [the signed X-Ray OTLP endpoint](https://docs.aws.amazon.com/xray/latest/devguide/xray-opentelemetry.html). The lab assumes the standard commercial AWS partition.

```sh
npm run cdk:deploy -- -c runtimeModel="$BEDROCK_MODEL_ID"
npm run agent:runtime -- "Refund order 103"
```

The caller needs `bedrock-agentcore:InvokeAgentRuntime` on the deployed Runtime and endpoint. The deployed demonstration accepts one prompt per invocation, uses the candidate prompt and resets its store. Dedicated lab requests can also exercise two scripted faults. Use the local runner for multi-turn sessions. Inspect the `TraceGroup` output and check the session ID, `strands-agents` scope, user message, model response, tool inputs and tool results before enabling paid sampling.

```sh
npm run cdk:deploy -- -c runtimeModel="$BEDROCK_MODEL_ID" -c online=true
```

[Online evaluation](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/create-online-evaluations.html) samples 10% of new sessions for helpfulness and tool selection. A small test can produce no samples. After sessions close, open [CloudWatch results](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/results-and-output.html) under GenAI Observability or the `Bedrock-AgentCore/Evaluations` namespace. Compare the number of evaluated sessions along with scores. For a drift exercise, pick a minimum sample count, set a CloudWatch alarm on a sustained decline and review affected traces before adjusting the rubric. Alarms and traffic routing are left to the operator.

## Cleanup

Stop or finish running Bedrock jobs first. Redeploy without `-c online=true` to remove sampling while keeping the Runtime flag. Use `npm run cdk:destroy` for the agent stack and `npm run auth:destroy` if you deployed the authorization stack. The stack retains its S3 bucket with seven-day object expiration. Delete that bucket separately once its data is no longer needed. The lab trace group is removed with the stack. Review service-created log groups, CDK bootstrap assets and account-level Transaction Search separately. Local reports are ignored by Git and remain on disk.
