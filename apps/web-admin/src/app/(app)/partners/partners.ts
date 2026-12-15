// People › Referrals (MESITA-5755): the words the page reads for each server
// state, and the one local change a deactivate makes. Pure.

import type { ChipTone } from "@/components/admin-ui";
import type {
  AdminPartner,
  PartnerCodeStatus,
  PartnerCommissionStatus,
  PartnerPurchaseKind,
  PartnerStripeStatus,
} from "./actions";

export const STRIPE_LABEL: Record<PartnerStripeStatus, { label: string; tone: ChipTone }> = {
  none: { label: "Stripe not connected", tone: "neutral" },
  onboarding: { label: "Stripe in progress", tone: "warning" },
  ready: { label: "Stripe ready", tone: "success" },
};

export const CODE_LABEL: Record<PartnerCodeStatus, { label: string; tone: ChipTone }> = {
  active: { label: "Active", tone: "success" },
  expired: { label: "Expired", tone: "neutral" },
  deactivated: { label: "Deactivated", tone: "danger" },
};

export const PURCHASE_LABEL: Record<PartnerPurchaseKind, string> = {
  place_create: "A new place",
  premier: "Premier",
};

/** Where a commission stands; an unknown status reads Unknown, never the raw key. */
export function commissionStatus(status: PartnerCommissionStatus | string): { label: string; tone: ChipTone } {
  switch (status) {
    case "pending":
      return { label: "Not sent yet", tone: "warning" };
    case "transferred":
      return { label: "Sent", tone: "success" };
    case "reversed":
      return { label: "Reversed", tone: "danger" };
    case "owed_back":
      return { label: "Owed back", tone: "danger" };
    case "void":
      return { label: "Void", tone: "neutral" };
    default:
      return { label: "Unknown", tone: "neutral" };
  }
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
