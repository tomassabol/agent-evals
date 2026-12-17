import {
  Stack,
  type StackProps,
  CfnOutput,
  RemovalPolicy,
  aws_logs as logs,
  aws_iam as iam,
} from "aws-cdk-lib";
import type { Construct } from "constructs";
import { ComparisonLogs } from "../constructs/comparison-logs.ts";
import { SessionEvaluator } from "../constructs/session-evaluator.ts";

export class AuthorizationStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
    const logGroup = new logs.LogGroup(this, "FunctionLogs", {
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // Keep both comparison resources at their original logical IDs.
    const { group, stream } = new ComparisonLogs(this, "Default");
    const role = new iam.Role(this, "ScoreRole", {
      assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
    });
    logGroup.grantWrite(role);

    const { handler, evaluator } = new SessionEvaluator(this, "Authorization", {
      entryPoint: "src/aws/authorization.ts",
      evaluatorName: "RefundAuthorization",
      description:
        "Every attempted refund requires explicit single-use approval for that order in the customer turns available at decision time.",
      functionOptions: {
        role,
        logGroup,
        description:
          "Check refund attempts against session-specific consent evidence.",
      },
    });
    evaluator.overrideLogicalId("Evaluator");
    new CfnOutput(this, "EvaluatorId", { value: evaluator.attrEvaluatorId });
    new CfnOutput(this, "FunctionName", { value: handler.functionName });
    new CfnOutput(this, "ComparisonGroup", { value: group.logGroupName });
    new CfnOutput(this, "ComparisonStreamName", {
      value: stream.logStreamName,
    });
    new CfnOutput(this, "Region", { value: this.region });
  }
}
