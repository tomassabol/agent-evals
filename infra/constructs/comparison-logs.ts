import { RemovalPolicy, aws_logs as logs } from "aws-cdk-lib";
import { Construct } from "constructs";

export class ComparisonLogs extends Construct {
  readonly group: logs.ILogGroup;
  readonly stream: logs.ILogStream;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    this.group = new logs.LogGroup(this, "ComparisonLogs", {
      logGroupName: "AgentEvals-RefundAuthorization",
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    this.stream = new logs.LogStream(this, "ComparisonStream", {
      logGroup: this.group,
      logStreamName: "comparisons",
      removalPolicy: RemovalPolicy.DESTROY,
    });
  }
}
