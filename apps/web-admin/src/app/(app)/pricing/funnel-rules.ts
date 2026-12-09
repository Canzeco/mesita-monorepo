// Admin › Pricing › Add and upgrade funnels (MESITA-6474): the shape
// admin-pricing-funnel answers, and the step labels the card prints.

export type FunnelCounts = { flows: number; steps: Record<string, number> };

export type StuckFlow = {
  flow_id: string;
  place_id: string | null;
  place_name: string | null;
  user_id: string | null;
  upgrade_started_at: string;
  claim_started_at: string;
};

export type FailedEvent = {
  id: string;
  type: string;
  received_at: string;
  error_code: string;
  detail: Record<string, unknown> | null;
  row_id: string | null;
};

export type PricingFunnel = {
  window_days: number;
  since: string;
  funnels: {
    add: FunnelCounts;
    upgrade: FunnelCounts;
    stuck: StuckFlow[];
    stuck_total: number;
    capped: boolean;
  } | null;
  failed_events: { events: FailedEvent[]; total: number } | null;
};

/** Each funnel's steps in order, with the label the card prints. */
export const ADD_STEP_LABELS: Array<[string, string]> = [
  ["add_started", "Started"],
  ["tier_shown", "Price shown"],
  ["checkout_started", "Checkout opened"],
  ["add_paid", "Paid"],
  ["place_added", "Place added"],
  ["add_abandoned", "Checkout abandoned"],
];

export const UPGRADE_STEP_LABELS: Array<[string, string]> = [
  ["upgrade_started", "Upgrade pressed"],
  ["claim_started", "Claim started"],
  ["claim_verified", "Claim verified"],
  ["checkout_started", "Checkout opened"],
  ["upgrade_paid", "Paid"],
];

/** "42%" of the flows started; "—" with none started. */
export function shareOf(n: number, of: number): string {
  if (!of) return "—";
  return `${Math.round((n / of) * 100)}%`;
}

/** How long a flow has waited at the claim, in whole hours or days. */
export function waitedFor(iso: string, nowMs: number): string {
  const ms = nowMs - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}
