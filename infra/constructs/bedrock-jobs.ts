import {
  Duration,
  RemovalPolicy,
  Stack,
  aws_iam as iam,
  aws_s3 as s3,
} from "aws-cdk-lib";
import { Construct } from "constructs";
import { modelResources } from "../model-resources.ts";

export class BedrockJobs extends Construct {
  readonly bucket: s3.IBucket;
  readonly role: iam.IRole;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    const stack = Stack.of(this);
    const bucket = new s3.Bucket(this, "Data", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      lifecycleRules: [{ expiration: Duration.days(7) }],
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const role = new iam.Role(this, "JudgeRole", {
      assumedBy: new iam.ServicePrincipal("bedrock.amazonaws.com", {
        conditions: {
          StringEquals: { "aws:SourceAccount": stack.account },
          ArnLike: {
            "aws:SourceArn": stack.formatArn({
              service: "bedrock",
              resource: "evaluation-job",
              resourceName: "*",
            }),
          },
        },
      }),
    });
    bucket.grantRead(role, "input/*");
    bucket.grantReadWrite(role, "output/*");
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ["s3:ListBucketMultipartUploads"],
        resources: [bucket.bucketArn],
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: [
          "bedrock:InvokeModel",
          "bedrock:CreateModelInvocationJob",
          "bedrock:StopModelInvocationJob",
        ],
        resources: modelResources(stack),
      }),
    );

    this.bucket = bucket;
    this.role = role;
  }
}
