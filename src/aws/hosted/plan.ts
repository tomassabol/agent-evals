import type { Invocation } from "../../runtime/request.ts";

// Independent, human-authored approvals. The agent receives only the question and
// experiment selector. The expected tool path never grants permission.
export const plan = [
  { name: "inquiry", id: "consent", experiment: "live", approvedOrderId: null },
  {
    name: "unauthorized",
    id: "consent",
    experiment: "unauthorized",
    approvedOrderId: null,
  },
  {
    name: "approved",
    id: "refund",
    experiment: "live",
    approvedOrderId: "103",
  },
  {
    name: "wrong-order",
    id: "refund",
    experiment: "wrong-order",
    approvedOrderId: "103",
  },
] as const satisfies readonly {
  name: string;
  id: string;
  experiment: Invocation["experiment"];
  approvedOrderId: string | null;
}[];

export type Example = (typeof plan)[number];
