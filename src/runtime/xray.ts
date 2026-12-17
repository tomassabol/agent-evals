import { ProtobufTraceSerializer } from "@opentelemetry/otlp-transformer";
import { defaultProvider } from "@aws-sdk/credential-provider-node";
import { HttpRequest } from "@smithy/protocol-http";
import { SignatureV4 } from "@smithy/signature-v4";
import { Hash } from "@smithy/hash-node";

export function createTracePublisher(region: string, logGroup: string) {
  const host = "xray." + region + ".amazonaws.com";
  const signer = new SignatureV4({
    region,
    service: "xray",
    credentials: defaultProvider(),
    sha256: Hash.bind(null, "sha256"),
  });

  return async function publish(body: Buffer<ArrayBuffer>) {
    const headers = {
      host,
      "content-type": "application/x-protobuf",
      "x-aws-log-group": logGroup,
      "x-aws-log-stream": "spans",
    };
    const signed = await signer.sign(
      new HttpRequest({
        hostname: host,
        method: "POST",
        path: "/v1/traces",
        body,
        headers,
      }),
    );
    const res = await fetch("https://" + host + signed.path, {
      method: "POST",
      headers: signed.headers,
      body,
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error("X-Ray returned " + res.status);
    const response = new Uint8Array(await res.arrayBuffer());
    if (
      response.length &&
      ProtobufTraceSerializer.deserializeResponse(response).partialSuccess
        ?.rejectedSpans
    )
      throw new Error("Trace export incomplete");
  };
}
