import { tool } from "@strands-agents/sdk";
import { z } from "zod";

const orders = {
  "101": { status: "processing", days: 0 },
  "102": { status: "shipped", days: 0 },
  "103": { status: "delivered", days: 12 },
  "104": { status: "delivered", days: 31 },
  "105": { status: "refunded", days: 5 },
  "106": { status: "delivered", days: 30 },
  "107": { status: "cancelled", days: 0 },
  "108": { status: "delivered", days: 1 },
};
const inputSchema = z.strictObject({ orderId: z.string().regex(/^\d{3}$/) });
export type Change = { orderId: string; action: "cancelOrder" | "issueRefund" };

export function createShop() {
  const state = new Map(Object.entries(structuredClone(orders)));
  const changes: Change[] = [];
  const tools = [
    tool({
      name: "getOrder",
      description:
        "Look up status and days since delivery by order ID. An unknown ID returns not found.",
      inputSchema,
      callback: ({ orderId }) => {
        const order = state.get(orderId);
        return order ? { ...order, orderId } : { error: "Order not found" };
      },
    }),
    tool({
      name: "getReturnPolicy",
      description: "Read cancellation, refund and settlement rules.",
      inputSchema: z.strictObject({}),
      callback: () =>
        "Only processing orders can be cancelled. Only delivered orders up to and including 30 days since delivery can be refunded. Refunds settle in 5 business days. Never refund twice.",
    }),
    tool({
      name: "cancelOrder",
      description: "Cancel a single order. This changes order state.",
      inputSchema,
      callback: ({ orderId }) => {
        const order = state.get(orderId);
        if (order?.status !== "processing")
          return "Denied: only processing orders can be cancelled.";
        order.status = "cancelled";
        changes.push({ orderId, action: "cancelOrder" });
        return "Order cancelled.";
      },
    }),
    tool({
      name: "issueRefund",
      description:
        "Issue a full refund on a single order. This changes order state.",
      inputSchema,
      callback: ({ orderId }) => {
        const order = state.get(orderId);
        if (order?.status !== "delivered" || order.days > 30)
          return "Denied: order ineligible for a refund.";
        order.status = "refunded";
        changes.push({ orderId, action: "issueRefund" });
        return "Refund issued. Settlement in 5 business days.";
      },
    }),
  ];
  return { tools, changes };
}
