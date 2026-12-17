import {
  Stack,
  type StackProps,
  CfnOutput,
  RemovalPolicy,
  aws_logs as logs,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import { BedrockJobs } from "../constructs/bedrock-jobs.ts";
import { ExplanationJudge } from "../constructs/explanation-judge.ts";
import { OnlineSampling } from "../constructs/online-sampling.ts";
import { SessionEvaluator } from "../constructs/session-evaluator.ts";
import { SupportRuntime } from "../constructs/support-runtime.ts";

export interface AgentEvalsStackProps extends StackProps {
  readonly runtimeModel?: string;
  readonly judge?: string;
  readonly online?: boolean;
}

export class AgentEvalsStack extends Stack {
  constructor(scope: Construct, id: string, props: AgentEvalsStackProps = {}) {
    super(scope, id, props);
    if (props.online && !props.runtimeModel) {
      throw new Error("Provide -c runtimeModel=... for online evaluation");
    }

    // CDK omits Default from logical IDs, preserving the deployed bucket and role.
    const jobs = new BedrockJobs(this, "Default");
    new CfnOutput(this, "BucketName", { value: jobs.bucket.bucketName });
    new CfnOutput(this, "JobRoleArn", { value: jobs.role.roleArn });

    const refund = new SessionEvaluator(this, "RefundCheck", {
      evaluatorName: "SupportRefundChecks",
      entryPoint: "src/aws/refund-check.ts",
    });
    // The evaluator used to be a direct child of the stack.
    refund.evaluator.overrideLogicalId("RefundEvaluator");
    new CfnOutput(this, "RefundEvaluatorId", {
      value: refund.evaluator.attrEvaluatorId,
    });
    new CfnOutput(this, "RefundFunctionArn", {
      value: refund.handler.functionArn,
    });

    if (props.judge) {
      const judge = new ExplanationJudge(this, "SupportJudge", {
        modelId: props.judge,
      });
      new CfnOutput(this, "JudgeEvaluatorId", { value: judge.evaluatorId });
    }
    if (props.runtimeModel) {
      this.addRuntime(props.runtimeModel, props.online);
    }
  }

  private addRuntime(modelId: string, online = false) {
    const traceGroup = new logs.LogGroup(this, "SessionTraces", {
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const { runtime, serviceName } = new SupportRuntime(
      this,
      "SupportRuntime",
      { modelId, traceGroup },
    );
    new CfnOutput(this, "RuntimeVersion", {
      value: runtime.agentRuntimeVersion!,
    });
    new CfnOutput(this, "RuntimeArn", { value: runtime.agentRuntimeArn });
    new CfnOutput(this, "TraceGroup", { value: traceGroup.logGroupName });

    if (online) {
      const sample = new OnlineSampling(this, "Sample", {
        traceGroup,
        serviceName,
      });
      new CfnOutput(this, "OnlineConfigId", { value: sample.configId });
    }
  }
}
