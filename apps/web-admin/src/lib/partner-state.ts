// The words of a Partner account's state (MESITA-8171), written once for the
// whole console: Objects › Partner Accounts and Approvals read them here. The
// server works the state out (supabase _shared/admin/partner-state.ts), in the
// order of docs/diagrams/commerce-account.md.

import type { ChipTone } from "@/components/admin-ui";

export const PARTNER_STATE = {
  setting_up: { label: "Setting up", tone: "neutral" },
  selling: { label: "Selling", tone: "success" },
  paused: { label: "Paused", tone: "warning" },
  payment_due: { label: "Payment due", tone: "warning" },
  in_collection: { label: "In collection", tone: "warning" },
  clearing: { label: "Payment clearing", tone: "neutral" },
  settled: { label: "Settled", tone: "neutral" },
} as const satisfies Record<string, { label: string; tone: ChipTone }>;

export type PartnerState = keyof typeof PARTNER_STATE;

/** Why a Paused account cannot sell now. */
export const PAUSED_BY = {
  mesita: "Mesita stopped its sales",
  leaving: "Its owner is taking the place out",
  hidden: "Guests can't see the place",
  new_owner: "The new owner has not signed",
  guarantor: "The guarantor has not signed",
  stripe: "Its Stripe account can't charge cards",
  capacity: "No live Prepaid capacity",
  switched_off: "The owner switched its sales off",
} as const;

export type PausedBy = keyof typeof PAUSED_BY;

/** A state as the server sends it. */
export type PartnerStanding = { state: PartnerState; pausedBy: PausedBy | null };

/** "Selling", or "Paused: Its Stripe account can't charge cards". */
export function partnerStateText(p: PartnerStanding): string {
  const label = PARTNER_STATE[p.state].label;
  return p.pausedBy ? `${label}: ${PAUSED_BY[p.pausedBy]}` : label;
}
