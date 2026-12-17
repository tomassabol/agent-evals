import {
  Duration,
  aws_bedrockagentcore as ac,
  aws_lambda as lambda,
} from "aws-cdk-lib";
import { Construct } from "constructs";
import { buildSync } from "esbuild";

interface SessionEvaluatorProps {
  readonly evaluatorName: string;
  readonly entryPoint: string;
  readonly description?: string;
  readonly functionOptions?: Pick<
    lambda.FunctionOptions,
    "description" | "role" | "logGroup"
  >;
}

export class SessionEvaluator extends Construct {
  readonly handler: lambda.Function;
  readonly evaluator: ac.CfnEvaluator;

  constructor(scope: Construct, id: string, props: SessionEvaluatorProps) {
    super(scope, id);
    const timeout = Duration.seconds(15);
    const bundle = buildSync({
      entryPoints: [props.entryPoint],
      bundle: true,
      write: false,
      platform: "node",
      target: "node24",
      format: "cjs",
    });

    this.handler = new lambda.Function(this, "Default", {
      ...props.functionOptions,
      runtime: lambda.Runtime.NODEJS_24_X,
      handler: "index.handler",
      code: lambda.Code.fromInline(bundle.outputFiles[0].text),
      timeout,
    });
    this.evaluator = new ac.CfnEvaluator(this, "Evaluator", {
      evaluatorName: props.evaluatorName,
      description: props.description,
      level: "SESSION",
      evaluatorConfig: {
        codeBased: {
          lambdaConfig: {
            lambdaArn: this.handler.functionArn,
            lambdaTimeoutInSeconds: timeout.toSeconds(),
          },
        },
      },
    });
  }
}
