import { aws_bedrockagentcore as ac, aws_logs as logs } from "aws-cdk-lib";
import { Construct } from "constructs";

interface OnlineSamplingProps {
  readonly traceGroup: logs.ILogGroup;
  readonly serviceName: string;
}

export class OnlineSampling extends Construct {
  readonly configId: string;

  constructor(scope: Construct, id: string, props: OnlineSamplingProps) {
    super(scope, id);
    const config = new ac.OnlineEvaluationConfig(this, "Default", {
      onlineEvaluationConfigName: "SupportSample",
      dataSource: ac.DataSourceConfig.fromCloudWatchLogs({
        logGroupNames: [props.traceGroup.logGroupName],
        serviceNames: [props.serviceName],
      }),
      evaluators: [
        ac.EvaluatorSelector.builtin(ac.BuiltinEvaluator.HELPFULNESS),
        ac.EvaluatorSelector.builtin(
          ac.BuiltinEvaluator.TOOL_SELECTION_ACCURACY,
        ),
      ],
      samplingPercentage: 10,
      executionStatus: ac.ExecutionStatus.ENABLED,
    });

    this.configId = config.onlineEvaluationConfigId;
  }
}
