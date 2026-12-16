import { z } from "zod";

import { callEdge } from "@/lib/edge";

// What the app reports about itself (the deleted web guest app's lib/analytics/track.ts and
// lib/premier-ads.ts). Both are fire-and-forget: a dropped report is nothing,
// and neither ever reaches the guest.

/** The product events this app fires. Each is in consumer-event-track's
 *  allowlist (its events.ts); add there first, then here. */
export type AnalyticsEvent =
  | "home_mode_view"
  | "home_card_open"
  | "home_card_save"
  | "location_gate_chosen"
  | "offer_sheet_opened"
  | "reserve_you_view"
  | "reserve_pro_shown"
  | "reserve_upgrade_tap";

const anything = z.object({}).passthrough();

/** One product event. Never throws, never awaited. A guest with no account
 *  sends nothing (the call table answers it without a call). */
export function trackEvent(event: AnalyticsEvent, payload: Record<string, unknown> = {}): void {
  void callEdge("consumer-event-track", { event, payload }, anything).catch(() => undefined);
}

const MESITA_PLACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What this launch already reported (the web's per-tab marks, MESITA-4460):
 *  a repeat never leaves. The server counts once per viewer a day anyway. */
const reported = new Set<string>();

/** An ad slot that reached the screen (impression) or was opened (tap). */
export function notePremierAd(placeId: string, kind: "impression" | "tap"): void {
  if (!MESITA_PLACE_ID.test(placeId)) return;
  const mark = `${kind}:${placeId}`;
  if (reported.has(mark)) return;
  reported.add(mark);
  void callEdge("consumer-premier-ad-record", { place_id: placeId, kind }, anything).catch(() => undefined);
}
