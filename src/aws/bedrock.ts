import { readFileSync } from "node:fs";
import {
  BedrockClient,
  CreateEvaluationJobCommand,
  GetEvaluationJobCommand,
} from "@aws-sdk/client-bedrock";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { required } from "../agent/agent.ts";
import { loadRun, save } from "../evals/report.ts";
import { dataset, judgeJob } from "./requests.ts";

const [, , dir, variant] = process.argv;
const region = required("AWS_REGION");
const client = new BedrockClient({ region });
if (dir === "status") {
  const job = await client.send(
    new GetEvaluationJobCommand({ jobIdentifier: variant }),
  );
  console.log(job.status, job.outputDataConfig, job.failureMessages);
  if (job.status === "Failed") process.exitCode = 1;
} else {
  if (variant !== "candidate" && variant !== "baseline")
    throw new Error("Pass a run directory and candidate or baseline");
  const report = loadRun(dir);
  const judge = required("JUDGE_MODEL_ID");
  const { BucketName, JobRoleArn } = JSON.parse(
    readFileSync("reports/stack.json", "utf8"),
  ).AgentEvals;
  const name = "support-" + variant + "-" + Date.now();
  const input = judgeJob(name, BucketName, JobRoleArn, judge, variant);
  await new S3Client({ region }).send(
    new PutObjectCommand({
      Bucket: BucketName,
      Key: "input/" + name + ".jsonl",
      Body: dataset(report, variant),
    }),
  );
  const { jobArn } = await client.send(new CreateEvaluationJobCommand(input));
  save(dir + "/" + name + ".json", { jobArn, input });
  console.log(
    "Job submitted. Check with npm run eval:bedrock -- status " + jobArn,
  );
}
