import {
  App,
  Stack,
  CfnOutput,
  Duration,
  RemovalPolicy,
  aws_bedrockagentcore as ac,
  aws_lambda as lambda,
  aws_logs as logs,
  aws_iam as iam,
} from "aws-cdk-lib";
import { buildSync } from "esbuild";
import { mkdirSync } from "node:fs";

mkdirSync("reports", { recursive: true });
const app = new App();
const stack = new Stack(app, "AgentEvalsAuthorization");
const logGroup = new logs.LogGroup(stack, "FunctionLogs", {
  retention: logs.RetentionDays.ONE_WEEK,
  removalPolicy: RemovalPolicy.DESTROY,
});
const comparisons = new logs.LogGroup(stack, "ComparisonLogs", {
  logGroupName: "AgentEvals-RefundAuthorization",
  retention: logs.RetentionDays.ONE_WEEK,
  removalPolicy: RemovalPolicy.DESTROY,
});
const stream = new logs.LogStream(stack, "ComparisonStream", {
  logGroup: comparisons,
  logStreamName: "comparisons",
  removalPolicy: RemovalPolicy.DESTROY,
});
const role = new iam.Role(stack, "ScoreRole", {
  assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
});
logGroup.grantWrite(role);
const code = buildSync({
  entryPoints: ["src/aws/authorization.ts"],
  bundle: true,
  write: false,
  platform: "node",
  target: "node24",
  format: "cjs",
});
const fn = new lambda.Function(stack, "Authorization", {
  runtime: lambda.Runtime.NODEJS_24_X,
  handler: "index.handler",
  code: lambda.Code.fromInline(code.outputFiles[0].text),
  role,
  logGroup,
  timeout: Duration.seconds(15),
  description:
    "Check refund attempts against session-specific consent evidence.",
});
const evaluator = new ac.CfnEvaluator(stack, "Evaluator", {
  evaluatorName: "RefundAuthorization",
  level: "SESSION",
  description:
    "Every attempted refund requires explicit single-use approval for that order in the customer turns available at decision time.",
  evaluatorConfig: {
    codeBased: {
      lambdaConfig: { lambdaArn: fn.functionArn, lambdaTimeoutInSeconds: 15 },
    },
  },
});
new CfnOutput(stack, "EvaluatorId", { value: evaluator.attrEvaluatorId });
new CfnOutput(stack, "FunctionName", { value: fn.functionName });
new CfnOutput(stack, "ComparisonGroup", { value: comparisons.logGroupName });
new CfnOutput(stack, "ComparisonStreamName", { value: stream.logStreamName });
new CfnOutput(stack, "Region", { value: stack.region });
