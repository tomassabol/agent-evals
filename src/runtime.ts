import { required } from "./env.ts";
import { createInvoker } from "./runtime/invocation.ts";
import { createRuntimeServer } from "./runtime/server.ts";
import { createTracing } from "./runtime/tracing.ts";

const trace = createTracing({
  region: required("AWS_REGION"),
  service: required("TRACE_SERVICE"),
  logGroup: required("TRACE_GROUP"),
});
createRuntimeServer(createInvoker(trace)).listen(8080, "0.0.0.0");
