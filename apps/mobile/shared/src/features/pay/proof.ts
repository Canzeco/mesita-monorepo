import { EdgeError } from "@/lib/edge";

// A PAYMENT'S PROOF (the deleted web guest app's ProofView, MESITA-3459): what consumer-payment-get's
// status means on screen. Every amount and state is the server's; this only
// chooses which words show and whether the screen keeps reading.

export type ProofPhase =
  /** Open or opening: a bill paid outside, waiting for the place. */
  | "confirming"
  /** Expired or failed: no money moved. */
  | "closed"
  /** needs_review: Mesita is checking it. */
  | "review"
  /** Refunded in full. */
  | "refunded"
  /** Paid (also partly refunded): the proof staff scan. */
  | "paid"
  /** Anything else this build does not know: never shown as paid. */
  | "unknown";

export function proofPhase(p: { status: string; paidAt: string | null }): ProofPhase {
  switch (p.status) {
    case "open":
    case "opening":
      return "confirming";
    case "expired":
    case "failed":
      return "closed";
    case "needs_review":
      return "review";
    case "refunded":
      return "refunded";
    default:
      return p.paidAt ? "paid" : "unknown";
  }
}

/** Whether the proof reads again every 5 s: until staff saw it, or while it
 *  still confirms. A refund, a closed or reviewed payment stops it. */
export function proofWatches(p: { status: string; paidAt: string | null; seenAt: string | null }): boolean {
  const phase = proofPhase(p);
  if (phase === "confirming") return true;
  return phase === "paid" && !p.seenAt;
}

/** A partly refunded payment's line: the server's refunded cents, else
 *  "Partly refunded"; null when nothing was refunded. */
export function partRefund(p: { status: string; refundedCents: number }): { cents: number | null } | null {
  if (p.status !== "partly_refunded") return null;
  return { cents: p.refundedCents > 0 ? p.refundedCents : null };
}

/** A 403 or 404: the payment is not this guest's (or not here). Never
 *  retried; the screen says so instead of blaming the connection. */
export function notOnAccount(err: unknown): boolean {
  return err instanceof EdgeError && (err.status === 403 || err.status === 404);
}
