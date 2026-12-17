import type { Stack } from "aws-cdk-lib";

export function modelResources(stack: Stack, modelId?: string) {
  const profile = (resourceName: string) =>
    stack.formatArn({
      service: "bedrock",
      resource: "inference-profile",
      resourceName,
    });
  const foundation = (region: string, model: string) =>
    `arn:${stack.partition}:bedrock:${region}::foundation-model/${model}`;

  if (modelId === "eu.amazon.nova-2-lite-v1:0") {
    return [profile(modelId), foundation("eu-*", "amazon.nova-2-lite-v1:0")];
  }
  return [foundation("*", "*"), profile("*")];
}
