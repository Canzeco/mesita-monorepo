import type { CommerceStatus } from "./actions";

/** The words and tone of a Commerce account's state, on Objects › Commerces
 *  and Objects › Stripes. */
export const COMMERCE_STATE: Record<CommerceStatus, { label: string; tone: "success" | "warning" | "neutral" }> = {
  open: { label: "Open", tone: "success" },
  payment_due: { label: "Payment due", tone: "warning" },
  in_collection: { label: "In collection", tone: "warning" },
  clearing: { label: "Payment clearing", tone: "neutral" },
  settled: { label: "Settled", tone: "neutral" },
};
