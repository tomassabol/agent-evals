import {
  Stack,
  aws_bedrockagentcore as ac,
  aws_ecr_assets as ecr,
  aws_logs as logs,
  aws_iam as iam,
} from "aws-cdk-lib";
import { Construct } from "constructs";
import { modelResources } from "../model-resources.ts";

interface SupportRuntimeProps {
  readonly modelId: string;
  readonly traceGroup: logs.ILogGroup;
}

export class SupportRuntime extends Construct {
  readonly runtime: ac.Runtime;
  readonly serviceName = "support_lab.DEFAULT";

  constructor(scope: Construct, id: string, props: SupportRuntimeProps) {
    super(scope, id);
    const runtime = new ac.Runtime(this, "Default", {
      runtimeName: "support_lab",
      tracingEnabled: true,
      agentRuntimeArtifact: ac.AgentRuntimeArtifact.fromAsset(".", {
        platform: ecr.Platform.LINUX_ARM64,
        exclude: [
          "node_modules",
          "reports",
          "cdk.out",
          ".git",
          ".github",
          "test",
          "infra",
          "npm-cache-local",
          ".env*",
        ],
      }),
      environmentVariables: {
        BEDROCK_MODEL_ID: props.modelId,
        TRACE_GROUP: props.traceGroup.logGroupName,
        TRACE_SERVICE: this.serviceName,
      },
    });
    runtime.role.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: [
          "bedrock:InvokeModel",
          "bedrock:InvokeModelWithResponseStream",
        ],
        resources: modelResources(Stack.of(this), props.modelId),
      }),
    );
    props.traceGroup.grantWrite(runtime.role);
    runtime.role.addToPrincipalPolicy(
      new iam.PolicyStatement({
        actions: ["xray:PutTraceSegments"],
        resources: ["*"],
      }),
    );

    this.runtime = runtime;
  }
}
