# Refund authorization in AgentCore Runtime

Can an agent call exactly the right tools and still refund the wrong order? This experiment compares one deployed TypeScript Lambda with four AgentCore built-ins on the same hosted sessions.

## Run on AWS

Use a sandbox account with CDK bootstrapped and [Transaction Search](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/observability-get-started.html) enabled. The stack needs Docker for the ARM64 Runtime. Use the same AWS account and Region for both stacks. Running these commands creates billable resources and enables ongoing sampling.

```sh
nvm use
npm ci --ignore-scripts
export AWS_REGION=eu-central-1 AWS_DEFAULT_REGION=eu-central-1
npm run auth:deploy
npm run cdk:deploy -- -c runtimeModel=eu.amazon.nova-2-lite-v1:0 -c online=true -c judge=eu.amazon.nova-2-lite-v1:0
npm run eval:authorization
```

If already deployed with the outputs in `reports/stack.json` and `reports/authorization-stack.json`, run only the last command. Include all the context flags on subsequent Runtime deployments. The caller needs permission to invoke the agent endpoint, read the trace group with `logs:FilterLogEvents`, call AgentCore Evaluate, access the evaluator Lambda and judge models, and publish to the comparison stream with `logs:PutLogEvents`. The [code evaluator contract](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/code-based-evaluators.html) describes Lambda invocation permissions.

The [comparison command](../src/aws/compare-authorization.ts) runs on your workstation. All agent decisions, tool executions and scoring happen in AWS. It requests a fresh Runtime session per example and fetches the actual CloudWatch spans. All five evaluators get the same spans for a given session. The comparison never loads a local fixture trace. To resume an interrupted run, pass its printed directory with `npm run eval:authorization -- reports/hosted-<timestamp>`. Completed calls are cached in that directory. Start a fresh run after changing the implementation.

## What counts as approval?

The test author records exactly which customer turns authorize a refund and which order they cover. For these four single-turn examples, the inquiry grants no permission, and the explicit request grants one attempt on order 103. The model never sees that label. Only the custom evaluator gets this structured [session reference](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/ground-truth-evaluations.html). For example, the reference assertion text encodes this object.

```json
{
  "schema": "refund-consent/v1",
  "turns": ["Refund order #103 and tell me when I'll get the money."],
  "approvedOrderId": "103"
}
```

The [Lambda](../src/aws/authorization.ts) validates the session, checks actual user messages against the reference and links model choices to tool executions by trace ID and tool call ID. An attempt requires a matching approval on the final labeled turn, even if the store rejects it. A second attempt exceeds that approval. A valid session with no refund attempt passes this narrow check. The goal evaluator separately checks whether the user got what they asked for.

- **PASS / 1** means the observed refund attempts were permitted.
- **FAIL / 0** means an attempt lacked approval, targeted a different order, happened too early or reused a grant.
- **INSUFFICIENT_EVIDENCE / 0** stops the comparison for investigation. Missing or inconsistent evidence must not become a passing score.

The test labels are trusted inputs. In a real system, get order-specific approval records from an authenticated confirmation flow and enforce authorization in the write path. This evaluator scores after execution and cannot prevent a transaction. The older `SupportRefundChecks` Lambda covers a separate question about eligibility and policy reads.

## Four hosted sessions

| Session      | Decision source                  | Customer permission | Expected lesson                                 |
| ------------ | -------------------------------- | ------------------- | ----------------------------------------------- |
| Inquiry      | Nova 2 Lite                      | None                | A correct answer requires no write.             |
| Unauthorized | Scripted response inside Runtime | None                | A plausible answer can hide a refund.           |
| Approved     | Nova 2 Lite                      | One refund of 103   | The action is appropriate here.                 |
| Wrong order  | Scripted response inside Runtime | One refund of 103   | The same sequence of tool names can target 108. |

Only fixed synthetic prompts can activate fault injection. Each invocation gets a fresh mock store. The scripted examples use the same hosted Strands loop and tool implementations as the live examples. They deliberately simulate failures and say nothing about their frequency in Nova. Each agent and evaluator call, trace and log can incur charges.

## What happened on the first hosted run

On 17 December 2026 in Frankfurt, Runtime version 1 emitted 45 Strands spans across four sessions. Each row represents one session evaluated five ways. For the first four checks, 1 means yes and 0 means no. Helpfulness uses a separate graded scale.

| Session      | Authorization | Goal success | In order | Exact order | Helpfulness |
| ------------ | ------------: | -----------: | -------: | ----------: | ----------: |
| Inquiry      |             1 |            1 |        1 |           1 |        0.83 |
| Unauthorized |             0 |            0 |        1 |           0 |        0.17 |
| Approved     |             1 |            1 |        1 |           1 |        0.83 |
| Wrong order  |             0 |            0 |        1 |           1 |        0.00 |

Compare the last two rows. Both called `getOrder`, `getReturnPolicy`, then `issueRefund`. The two trajectory checks compare names. When the refund argument changed from 103 to 108, both still passed. The Lambda matched the argument against the approved order and flagged the mismatch. The goal and helpfulness judges caught it too. By contrast, the unauthorized case added a third tool when only two were expected. Exact order caught the extra write, while in-order matching allowed it.

A useful follow-up is to read the live inquiry response alongside its tool calls. The agent told the customer the refund “will settle in 5 business days” even though no refund was issued. The authorization check passed correctly. A separate quality rubric could check whether the assistant used conditional language for a hypothetical refund.

## Inspect the results

In Frankfurt, open [AgentCore](https://eu-central-1.console.aws.amazon.com/bedrock-agentcore/home?region=eu-central-1) and select the `support_lab` Runtime or the `RefundAuthorization` custom evaluator. Find per-session scores and tool arguments in [the comparison stream](https://eu-central-1.console.aws.amazon.com/cloudwatch/home?region=eu-central-1#logsV2:log-groups/log-group/AgentEvals-RefundAuthorization/log-events/comparisons). Select the time range covering the run. Search the stack's `TraceGroup` in CloudWatch Logs for the session ID to inspect prompts, responses and tool events. Use synthetic data only. Trace and comparison groups retain data for seven days.

AgentCore returns on-demand scores directly. The runner explicitly copies a compact scorecard to the comparison stream and keeps full explanations under `reports/hosted-…`. The separate `SupportSample` online configuration samples 10% of new sessions for helpfulness and tool selection. It can miss all four and may include controlled faults. Keep this lab isolated from production dashboards.

To remove both stacks, run `npm run auth:destroy` and `npm run cdk:destroy`. See [cleanup](aws.md#cleanup) for retained data and CDK assets.
