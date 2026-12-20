import type { StatusTone, TicketStatus } from "@/components/status-box";
import type { Progress } from "@/components/ticket-progress";
import { moneyLabel } from "@/generated/shared/lib/money";
import { day } from "@/lib/clock";
import type { useT } from "@/lib/i18n/useT";

import { stateKey, type PartnerCommissionState, type PartnerPurchase } from "./partners";
import type { TicketRow } from "./ticket-rows";

// THE REFERRAL TICKET'S LIFE (Pato, MESITA-7142; docs/diagrams/referral-ticket.mmd):
// a place's checkout with the guest's code is paid, the money clears, and the
// payout reaches their bank. The state is the server's; these only say which
// step of the road it stands on and in which words. While bank payouts are
// closed nothing here promises a payout's day.

type T = ReturnType<typeof useT>;

const TONE: Record<PartnerCommissionState, StatusTone> = {
  clearing: "amber",
  on_hold: "amber",
  needs_bank: "amber",
  ready: "green",
  problem: "amber",
  on_its_way: "blue",
  paid: "green",
  void: "grey",
};

/** Where each state stands: 0 the checkout, 1 the money cleared, 2 the payout.
 *  `says`: the state's own word replaces the step's. */
const STOP: Record<PartnerCommissionState, { at: 0 | 1 | 2; says?: true; ends?: true }> = {
  clearing: { at: 0 },
  on_hold: { at: 1, says: true },
  needs_bank: { at: 1 },
  ready: { at: 1 },
  problem: { at: 2, says: true },
  on_its_way: { at: 2, says: true },
  paid: { at: 2 },
  void: { at: 1, says: true, ends: true },
};

const LINE: Record<PartnerCommissionState, string> = {
  clearing: "mePartners.lineClearing",
  on_hold: "mePartners.lineHold",
  needs_bank: "mePartners.lineNeedsBank",
  ready: "mePartners.lineReady",
  problem: "mePartners.lineProblem",
  on_its_way: "mePartners.lineOnItsWay",
  paid: "mePartners.linePaid",
  void: "mePartners.lineVoid",
};

/** The ticket's word and colour. Kept for the guest is good news, not a task. */
export function referralStatus(t: T, state: PartnerCommissionState, payoutsOpen: boolean): TicketStatus {
  const tone = state === "needs_bank" && !payoutsOpen ? "green" : TONE[state];
  return { key: state, label: t(stateKey(state, payoutsOpen)), tone };
}

/** The bar every ticket has at its top. */
export function referralProgress(t: T, state: PartnerCommissionState, payoutsOpen: boolean): Progress {
  const { at, says, ends } = STOP[state];
  const status = referralStatus(t, state, payoutsOpen);
  const road = [t("mePartners.roadPaid"), t("mePartners.roadCleared"), t("mePartners.roadPayout")];
  const steps = road.map((step, i) => (i === at && says ? status.label : ends && i > at ? "" : step));
  return { steps, at, tone: status.tone, ended: ends === true };
}

/** What the state means for the guest, one sentence, as a catalog key. Pure. */
export function referralLine(state: PartnerCommissionState, payoutsOpen: boolean): string {
  return !payoutsOpen && (state === "needs_bank" || state === "ready") ? "mePartners.lineKept" : LINE[state];
}

/** What was bought, in the reader's words: "Place added with Premier",
 *  "Premier, one year". Max is an older plan. */
export function boughtWords(t: T, p: Pick<PartnerPurchase, "bought" | "plan">): string {
  const plan = p.plan === "max" ? "Max" : "Premier";
  switch (p.bought) {
    case "place_create":
      return p.plan ? t("mePartners.boughtPlaceWith", { plan }) : t("mePartners.boughtPlace");
    case "upgrade":
      return t("mePartners.boughtUpgrade");
    case "renewal":
      return t("mePartners.boughtAnotherYear", { plan });
    case "max":
    case "pro":
      return t("mePartners.boughtYear", { plan });
  }
}

/** Referrals › Redeemed: the rows Tickets draws. One that has not reached the
 *  bank yet is under way. */
export function referralRows(t: T, purchases: PartnerPurchase[], payoutsOpen: boolean): TicketRow[] {
  return purchases.map((p) => {
    const at = new Date(p.created_at);
    return {
      key: `referral-${p.id}`,
      kind: "referrals",
      what: t("tickets.label.referral"),
      title: p.place_name ?? t("mePartners.aPlace"),
      detail: [boughtWords(t, p), Number.isNaN(at.getTime()) ? null : day(at)].filter(Boolean).join(" · "),
      photo: null,
      amount: moneyLabel(p.commission_cents, p.currency.toUpperCase()),
      status: referralStatus(t, p.state, payoutsOpen),
      at: p.created_at || null,
      open: p.state !== "paid" && p.state !== "void",
      from: p,
    };
  });
}
