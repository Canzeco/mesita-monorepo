import type { SupabaseClient } from "@supabase/supabase-js";
import { invokeEF } from "@/lib/api/_invoke";

// The events the First Stage fires (MESITA-2087). Add here AND to
// consumer-web-track-event's allowlist before a call site ships a new one.
// Nothing enforces this pairing at compile time, so
// `analytics-events-paired.test.ts` reads both files, strips the `//`
// comments, and asserts that every quoted name in this union is one the EF
// accepts and one some call site fires.
export type AnalyticsEvent =
  // BottomNav, every tab tap.
  | "nav_tab_tap"
  // MESITA-1697 — Home's modes, now the rows of Home's column (MESITA-2409).
  // `nav_tab_tap` fires from BottomNav only, so every in-Home switch was
  // invisible until this. `home_card_open` came back
  // as the Places tile tap (MESITA-2384).
  | "home_mode_view"
  // Places tile taps and saves carry source, rank and final score
  // (MESITA-2384), so Premier's effect can be measured (MESITA-2925).
  | "home_card_open"
  | "home_card_save"
  // MESITA-2590 — Social's person card "Open Instagram", to measure leakage.
  | "social_open_instagram"
  // MESITA-4375 — the offer funnel's baseline before Apple Pay / Google Pay:
  // paid ÷ opened, split by saved card; first-time is derived from
  // wallet_purchases at report time.
  | "offer_sheet_opened"
  | "voucher_paid"
  // MESITA-4209 — the Home offer box: which voucher was showing, which place.
  | "offer_chip_tap"
  // MESITA-4708: express_ready / express_failed (MESITA-4384) left with
  // Apple Pay / Google Pay on a bill, their only caller.
  // MESITA-4394 — reserve flow. `blocked` on the You view splits guests
  // who still have reservations from guests who do not.
  | "reserve_you_view"
  | "reserve_pro_shown"
  | "reserve_upgrade_tap"
  // MESITA-4124 — which pay step the guest reached, so drop-off is a count.
  | "pay_step_view"
  // MESITA-4542 — Home's location gate: the chooser drew (once per page
  // load), and a location was then picked (source device · saved · pin).
  | "location_gate_shown"
  | "location_gate_chosen"
  // MESITA-5145 — the Pay Bill offer: shown once per bill id, and its Not now.
  // Each carries place_id, voucher and bill_id; "bought" is counted on the
  // server from wallet_purchases.origin, never a client event.
  | "pay_bill_offer_shown"
  | "pay_bill_offer_dismissed";

/**
 * Fire-and-forget product event. NEVER throws and NEVER awaited by a
 * caller that cares about it — a dropped event is nothing, a UI that stalls
 * or errors because analytics is down is a regression this must not cause.
 */
export function trackEvent(
  client: SupabaseClient,
  event: AnalyticsEvent,
  payload: Record<string, unknown> = {},
): void {
  void invokeEF<Record<string, never>>(client, "consumer-web-track-event", {
    event,
    payload,
  }).catch(() => {
    // Analytics is best-effort. Nothing reads this reject; the guest is
    // never told their tap didn't get counted.
  });
}
