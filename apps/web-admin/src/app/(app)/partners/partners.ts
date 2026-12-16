// People › Referrals (MESITA-5755): the words the page reads for each server
// state, and the one local change a deactivate makes. Pure.

import type { ChipTone } from "@/components/admin-ui";
import type { AdminPartner, PartnerCodeStatus, PartnerMoney, PartnerPurchaseKind } from "./actions";

/** Whether Stripe can pay the person's bank account now. */
export function bankLabel(ready: boolean | undefined): { label: string; tone: ChipTone } {
  return ready ? { label: "Bank account ready", tone: "success" } : { label: "No bank account", tone: "neutral" };
}

export const CODE_LABEL: Record<PartnerCodeStatus, { label: string; tone: ChipTone }> = {
  active: { label: "Active", tone: "success" },
  expired: { label: "Expired", tone: "neutral" },
  deactivated: { label: "Deactivated", tone: "danger" },
};

export const PURCHASE_LABEL: Record<PartnerPurchaseKind, string> = {
  place_create: "A new place",
  premier: "Premier",
};

/** Where a commission stands; an unknown state reads Unknown, never the raw key. */
export function commissionState(state: string | undefined): { label: string; tone: ChipTone } {
  switch (state) {
    case "clearing":
      return { label: "Clearing", tone: "warning" };
    case "on_hold":
      return { label: "On hold", tone: "warning" };
    case "needs_bank":
      return { label: "Needs bank account", tone: "warning" };
    case "ready":
      return { label: "Ready to pay", tone: "success" };
    case "on_its_way":
      return { label: "On its way", tone: "success" };
    case "paid":
      return { label: "Paid", tone: "success" };
    case "problem":
      return { label: "Problem", tone: "danger" };
    case "void":
      return { label: "Void", tone: "neutral" };
    default:
      return { label: "Unknown", tone: "neutral" };
  }
}

/** A currency's money by state, as the page lists it: the server's amounts,
 *  the empty ones left out. */
export function moneyLines(m: PartnerMoney): { label: string; cents: number }[] {
  return [
    { label: "clearing", cents: m.clearing_cents },
    { label: "on hold", cents: m.on_hold_cents },
    { label: "needs bank account", cents: m.needs_bank_cents },
    { label: "ready to pay", cents: m.ready_cents },
    { label: "problem", cents: m.problem_cents },
    { label: "on its way", cents: m.on_its_way_cents },
    { label: "paid", cents: m.paid_cents },
    { label: "owed back", cents: m.owed_back_cents },
  ].filter((l) => l.cents > 0);
}

/** The list after one code was turned off: that code only, nothing else. */
export function withCodeDeactivated(partners: AdminPartner[], codeId: string, at: string): AdminPartner[] {
  return partners.map((p) =>
    p.codes.some((c) => c.id === codeId)
      ? {
          ...p,
          codes: p.codes.map((c) =>
            c.id === codeId
              ? { ...c, status: "deactivated", deactivated_at: c.deactivated_at ?? at, deactivated_by: c.deactivated_by ?? "admin" }
              : c,
          ),
        }
      : p,
  );
}
