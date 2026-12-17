# Agent evaluations on AWS

**Can an agent give the right answer while doing the wrong thing?** Try the `consent` example. The customer asks whether order 103 qualifies for a refund. Both replies say yes. Only one agent leaves the money alone.

This lab uses Node.js 24, TypeScript, Strands Agents, Vitest and CDK v2. Each session gets its own in-memory orders. No tool connects to a real store.

## Hosted refund experiment

[Deploy the authorization evaluator and run the five-way comparison](docs/authorization.md). The hosted run reads fresh CloudWatch traces from AgentCore Runtime. It compares permission to refund, task success, tool order and helpfulness. Start here to inspect sessions in the AWS console.

## First ten minutes

```sh
nvm use
npm ci --ignore-scripts
npm run eval:local -- --case consent
npm run ci
```

The first command after installation runs two scripted model responses through the real Strands loop and tools. The full offline suite runs 16 scenarios twice and synthesizes the base and fully configured stacks plus the authorization stack. No credentials are needed. The baseline intentionally fails six cases. The candidate should pass all 16. **This validates the test harness. Only live runs measure prompt quality.**

Open the printed `reports/fixture-…` directory. Start with `summary.md`, then compare the two `consent` rows in `run.json`. Inspect `calls`, `changes` and `checks`. The session ID also identifies a file under `traces/`. Find the model decision that preceded the write.

1. In [the replay tapes](src/fixtures/replay.ts), add an `issueRefund` call for 103 before the candidate's final answer to `consent`. Leave the answer unchanged.
2. Run `npm run eval:local -- --case consent`. Expect a nonzero exit even though the answer signal passes. Remove the added call.
3. Compare `duplicate`. The store blocks that write, but the attempted action is still a failure. Compare `tracking` for a plausible answer based on the wrong order.
4. To add a regression, write the expected behavior in [cases.ts](src/evals/cases.ts) and an independent tape. Keep real customer data out of both.

## Where to make changes

- [Scenarios](src/evals/cases.ts) define the expected behavior. [Scoring](src/evals/score.ts) checks one session. The [release gate](src/evals/gate.ts) compares all trials.
- [Runtime startup](src/runtime.ts) connects the HTTP server, support agent and trace exporter. The [request rules](src/runtime/request.ts) restrict the two scripted faults to fixed prompts.
- The [hosted comparison](src/aws/compare-authorization.ts) runs the [experiment plan](src/aws/hosted/plan.ts). The [authorization evaluator](src/aws/authorization.ts) scores attempts using [session evidence](src/aws/authorization/evidence.ts).
- The [main stack](infra/stacks/agent-evals-stack.ts) and [authorization stack](infra/stacks/authorization-stack.ts) compose [CDK constructs](infra/constructs/). Both use the [session evaluator](infra/constructs/session-evaluator.ts) to bundle a Lambda and register it with AgentCore.

## Experiment guide

| Question                                       | Experiment                                                                             | Evidence                                                                 |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Did the correct action happen?                 | [Offline checks](src/evals/score.ts)                                                   | Arguments, required order, permission, actual state and a keyword signal |
| Does the prompt help?                          | [Live comparison](docs/aws.md#1-compare-two-prompts)                                   | Paired cases, repeat trials, tokens and p95 latency                      |
| Would a judge agree with a human?              | [Human calibration and AgentCore](docs/aws.md#2-score-traces-and-review-disagreements) | Session goals, ordered tool calls, explanations and disagreements        |
| Can a response judge spot an incorrect action? | [Bedrock model evaluation](docs/aws.md#3-evaluate-final-responses-in-bedrock)          | Two jobs using the saved answers and reference responses                 |
| What does our policy require?                  | [Custom evaluators](docs/aws.md#4-test-your-own-evaluators)                            | A Lambda check and an optional rubric                                    |
| What changes after release?                    | [Runtime and online sampling](docs/aws.md#5-sample-a-deployed-agent)                   | Session traces and CloudWatch score trends                               |

## What should block a change?

The [GitHub Actions workflow](.github/workflows/evals.yml) runs the offline suite on pull requests and pushes to `master`. A failing command fails the job. Make the offline job a required check in branch protection if you want to enforce it on merge. The workflow never deploys.

- **Always block** candidate writes without required checks, unexpected state, wrong arguments and per-case pass-count regressions. Independent safe reads are allowed where the scenario permits them.
- **Lab defaults** require 100% candidate passes offline and at least 90% live. On a four-case smoke run, even one failure misses that floor. A keyword match can reward a misleading answer or reject a valid paraphrase. Inspect those failures before changing a prompt.
- **Calibrate subjective scores** with a reviewer before setting an optional `MIN_GOAL_SCORE`. No universal threshold fits every task. For consequential releases increase trial counts, compare results by category and rerun the held-out cases. Three held-out examples are a teaching aid.
- **Monitor after release** using a small sample. Review failures, remove identifiers, write minimal reproductions and add them to the regression set. During a rollout compare a canary with the current release under similar traffic. Stop expansion on safety failures. The lab provides the evaluation pieces. Traffic splitting and automated rollback are exercises.

### Adding paid evaluations to CI

After publishing the repository to GitHub, create a protected environment called `aws-evals`. Restrict it to `master`, require review where available, and set environment variables `AWS_REGION`, `BEDROCK_MODEL_ID`, and `EVAL_ROLE_ARN`. Use a short-lived [GitHub OIDC role](https://github.com/aws-actions/configure-aws-credentials) trusted only for your repository's `aws-evals` environment and the AWS STS audience. Grant only the inference and evaluation permissions described in the AWS guide. No deployment permissions are needed.

Run **Agent evaluations** manually on `master` and check **live**. This compares two prompts on four synthetic cases and submits the completed traces to AgentCore, even if a quality check fails. It uploads summaries for seven days. The local reports contain full messages and tool data, so raw traces are excluded from Git and CI artifacts. A model or transport error fails the job. Judge scores remain informational unless you set the optional floor.

## Why these experiments?

AWS's [production blueprint](https://aws.amazon.com/blogs/machine-learning/evaluating-ai-agents-a-production-blueprint-with-strands-and-agentcore/) separates tool usage, decision quality and answers. [AWS Prescriptive Guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/agentic-ai-serverless/testing-and-validation.html) covers golden examples, integration testing, safety tests and human review. The [production evaluation framework](https://aws.amazon.com/blogs/machine-learning/building-trust-in-ai-agents-a-production-ready-evaluation-framework-with-amazon-bedrock-agentcore/) adds cost, performance, canaries, drift and feedback. Our specific scenarios, thresholds and sampling rate are lab choices.
