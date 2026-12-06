// consumer-event-track's allowlist and payload rules, pure (tested by
// events.test.ts).

// Add a new event here before a client ships it.
export const ALLOWED_EVENTS: ReadonlySet<string> = new Set([
  "nav_tab_tap",
  // MESITA-1697 — Home's modes. See track.ts.
  "home_mode_view",
  "home_card_open",
  "home_card_save",
  // MESITA-2590 — Social's "Open Instagram" on the person card, to measure
  // how often a guest leaves for Instagram.
  "social_open_instagram",
  // MESITA-4375 — the offer funnel's baseline before Apple Pay / Google Pay:
  // an offer's sheet opened (with whether a saved card was ready), and a
  // voucher paid (method saved_card until express ships).
  "offer_sheet_opened",
  "voucher_paid",
  // MESITA-4209 — a tap on Home's offer box, with the voucher then showing.
  "offer_chip_tap",
  // MESITA-4708: express_ready / express_failed (MESITA-4384) left with
  // Apple Pay / Google Pay on a bill, their only caller.
  // MESITA-4394 — the reserve-flow Pro offer: You step (blocked or not),
  // the hidden Pro step, and Upgrade.
  "reserve_you_view",
  "reserve_pro_shown",
  "reserve_upgrade_tap",
  // MESITA-4124 — the guest reached a pay step (bill, tip, method, pay).
  "pay_step_view",
  // MESITA-4542 — Home's location gate: shown, then a location picked.
  "location_gate_shown",
  "location_gate_chosen",
  // MESITA-5145 — the Pay Bill offer: the box shown (once per bill id), and
  // its Not now. Each carries place_id, voucher and bill_id; Admin's
  // admin-bill-offer-stats-get counts distinct bill_id. Bought is
  // counted from wallet_purchases.origin, never a client event.
  "pay_bill_offer_shown",
  "pay_bill_offer_dismissed",
]);

/** MESITA-4384: correlation ids are short; a longer one is cut. */
export const ID_FIELDS = ["request_id", "purchase_id", "place_id", "bill_id"] as const;
export const ID_MAX = 64;

/** MESITA-5145: the Pay Bill offer's events must name the place, the
 *  voucher and the bill (the stats count distinct bill_id). The field that
 *  is missing, or null. Pure. */
export const BILL_OFFER_EVENTS: ReadonlySet<string> = new Set(["pay_bill_offer_shown", "pay_bill_offer_dismissed"]);
export function missingBillOfferField(event: string, payload: Record<string, unknown>): string | null {
  if (!BILL_OFFER_EVENTS.has(event)) return null;
  for (const f of ["place_id", "voucher", "bill_id"]) {
    if (typeof payload[f] !== "string" || (payload[f] as string).length === 0) return f;
  }
  return null;
}

/** MESITA-6161: a stored payload is small; one over this many bytes of JSON is refused. */
export const PAYLOAD_MAX_BYTES = 2048;

/** A payload's string values are cut to this many characters. */
export const PAYLOAD_STRING_MAX = 256;

/** Whether the stored payload is over PAYLOAD_MAX_BYTES as JSON. Pure. */
export function payloadTooBig(payload: Record<string, unknown>): boolean {
  return new TextEncoder().encode(JSON.stringify(payload)).length > PAYLOAD_MAX_BYTES;
}

/** The payload as stored: a copy of an object (an array or a scalar is `{}`),
 *  with id fields cut to ID_MAX (a non-string id is null) and only scalar
 *  values kept, strings cut to PAYLOAD_STRING_MAX: nothing nested is stored. Pure. */
export function storedPayload(raw: unknown): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string") payload[k] = v.slice(0, PAYLOAD_STRING_MAX);
      else if (typeof v === "boolean" || v === null || (typeof v === "number" && Number.isFinite(v))) payload[k] = v;
    }
  }
  for (const f of ID_FIELDS) {
    if (f in payload) payload[f] = typeof payload[f] === "string" ? (payload[f] as string).slice(0, ID_MAX) : null;
  }
  if (typeof payload.voucher === "string") payload.voucher = payload.voucher.slice(0, ID_MAX);
  return payload;
}
