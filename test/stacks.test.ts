import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { AgentEvalsStack } from "../infra/stacks/agent-evals-stack.ts";
import { AuthorizationStack } from "../infra/stacks/authorization-stack.ts";

const evaluator = "AWS::BedrockAgentCore::Evaluator";
const runtime = "AWS::BedrockAgentCore::Runtime";
const sampling = "AWS::BedrockAgentCore::OnlineEvaluationConfig";

describe("AgentEvals", () => {
  it("preserves the retained bucket and the base evaluator without deploying a runtime", () => {
    const stack = new AgentEvalsStack(new App(), "AgentEvals");
    const template = Template.fromStack(stack);
    template.hasResource("AWS::S3::Bucket", { DeletionPolicy: "Retain" });
    template.hasOutput("BucketName", { Value: { Ref: "Data666C94C7" } });
    template.hasOutput("RefundEvaluatorId", {
      Value: { "Fn::GetAtt": ["RefundEvaluator", "EvaluatorId"] },
    });
    template.resourceCountIs(evaluator, 1);
    template.resourceCountIs(runtime, 0);
    template.resourceCountIs(sampling, 0);
  });

  it("requires a runtime for online sampling", () => {
    expect(
      () => new AgentEvalsStack(new App(), "AgentEvals", { online: true }),
    ).toThrow("runtimeModel");
  });

  it("connects the sampler to the runtime trace group and enables the optional judge", () => {
    const stack = new AgentEvalsStack(new App(), "AgentEvals", {
      judge: "judge-model",
      runtimeModel: "support-model",
      online: true,
    });
    const template = Template.fromStack(stack);
    template.resourceCountIs(evaluator, 2);
    template.hasResourceProperties(evaluator, {
      EvaluatorName: "SupportExplanation",
      Level: "TRACE",
    });
    template.hasResourceProperties(runtime, {
      EnvironmentVariables: {
        BEDROCK_MODEL_ID: "support-model",
        TRACE_GROUP: { Ref: "SessionTraces93FC8EDE" },
        TRACE_SERVICE: "support_lab.DEFAULT",
      },
    });
    template.hasResourceProperties(sampling, {
      DataSourceConfig: {
        CloudWatchLogs: {
          LogGroupNames: [{ Ref: "SessionTraces93FC8EDE" }],
          ServiceNames: ["support_lab.DEFAULT"],
        },
      },
      Rule: { SamplingConfig: { SamplingPercentage: 10 } },
    });
  });
});

it("keeps the authorization evaluator and comparison log separate from the main stack", () => {
  const stack = new AuthorizationStack(new App(), "AgentEvalsAuthorization");
  const template = Template.fromStack(stack);
  template.resourceCountIs(runtime, 0);
  template.hasResourceProperties(evaluator, {
    EvaluatorName: "RefundAuthorization",
    Level: "SESSION",
    EvaluatorConfig: {
      CodeBased: {
        LambdaConfig: {
          LambdaArn: { "Fn::GetAtt": ["AuthorizationAE2C3694", "Arn"] },
          LambdaTimeoutInSeconds: 15,
        },
      },
    },
  });
  template.hasOutput("ComparisonGroup", {
    Value: { Ref: "ComparisonLogs2A251756" },
  });
  template.hasOutput("ComparisonStreamName", {
    Value: { Ref: "ComparisonStream28F07128" },
  });
});
