// One push switch as the page draws it. The list, its order, each event's
// name and its default are the server's (PUSH_EVENTS in
// supabase/functions/_shared/notifications/policy.ts): the console keeps no
// copy of them, only the one line saying when each fires.
export type PushSwitchRow = {
  name: string;
  /** The event, in the server's words. */
  label: string;
  /** Whether it sends a push when nothing is stored for it. */
  default: boolean;
  on: boolean;
};

/** When each event fires, by event type. A type the server adds before this
 *  map learns it shows its name alone. */
export const WHEN_IT_FIRES: Record<string, string> = {
  voucher_principal_credited: "When a guest's voucher purchase lands in their balance.",
  bonus_credited: "When a voucher's bonus is added to a guest's balance.",
  bill_payment_completed: "When a guest finishes paying a bill at a place.",
  reservation_made: "When a guest's reservation request reaches the place.",
  reservation_finished: "When the place confirms or declines, the request expires, or the place cancels.",
  reservation_needs_answer: "When the place counter-offers or proposes a change the guest must answer.",
};

/** Events the page does not list (MESITA-7318): each belongs to a feature
 *  that is built and switched off (Bids, yearly Premier subscriptions, ending
 *  a Commerce account, refunds), so its switch decides nothing today. The
 *  server keeps the event and its default; when the feature opens, take its
 *  name out of this set and give it a line above. */
export const OFF_FEATURE_EVENTS: ReadonlySet<string> = new Set([
  "premier_renewal_reminder",
  "premier_billing",
  "bid_team",
  "bid_guest",
  "commerce_ended",
  "guest_payouts",
]);

/** The `notifications` section's answer as rows, in the server's order. A
 *  switch is on only for the boolean true; the server already folds a missing
 *  key into its default. */
export function pushSwitchRows(data: { config?: unknown; known?: unknown }): PushSwitchRow[] {
  const states = (data.config && typeof data.config === "object" ? data.config : {}) as Record<string, unknown>;
  const known = Array.isArray(data.known) ? data.known : [];
  const rows: PushSwitchRow[] = [];
  for (const entry of known) {
    const k = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    if (typeof k.name !== "string" || k.name === "") continue;
    if (OFF_FEATURE_EVENTS.has(k.name)) continue;
    rows.push({
      name: k.name,
      label: typeof k.label === "string" && k.label !== "" ? k.label : k.name,
      default: k.default === true,
      on: states[k.name] === true,
    });
  }
  return rows;
}
