// The guest's own visits (MESITA-3688): the read behind Activity › Visits
// and the one place that says which wallet payments belong to a visit.
//
// MESITA-5230 (Pato, 2026-11-29: "Visits must only be saved if the ticket was
// completed. else don't even save it."): a visit is a PAID ticket. Only
// pay_bills with status paid are read (MESITA-5452: the bill is the visit); a
// bill that ended unpaid is never a visit, and a live one shows on the QR
// screen, not here.
//
//   pay_bills (this guest, this money mode, paid, newest first, 51)
//     └─ wallet_payments where bill_id in those bills (LIST_PART_COLUMNS)
//          → part_payment_ids per tab
//     └─ profiles (name, slug, round photo) for the places
//
// A failed parts read fails the whole call: a visit without its parts would
// leave them in Payments. Hashes and proof tokens never leave: each row is
// mapped field by field. MESITA-5810: a visit's state is `ticket_status`
// (catalog) and `state` (the handshake's step); no older tab word.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { billAsTab, LIST_PART_COLUMNS } from "./tab.ts";
import { type BillRow, billState, type BillState, type BillTicket, billTicket } from "./pay-bill.ts";
import { readWalletPlaces } from "../wallet/wallet.ts";

export const VISITS_LIMIT = 50;

const LIST_BILL_COLUMNS =
  "id, consumer_id, place_id, status, currency, livemode, bill_cents, tip_cents, ticket, paid_at, deadline_at, created_at, updated_at, held_at, tender, credit_cents, cash_cents, card_cents, charging_at, end_reason";

export type GuestVisit = {
  tab_id: string;
  place: { id: string; name: string | null; slug: string | null; photo_url: string | null };
  /** MESITA-5543: the catalog's status (always Completed here: a visit is a
   *  paid bill) and the reason of a Cancelled one (so always null). */
  ticket_status: BillTicket["ticket_status"];
  cancel_reason: BillTicket["cancel_reason"];
  /** MESITA-5810: the handshake's step (billState; always paid here). */
  state: BillState;
  currency: string;
  bill_cents: number | null;
  /** MESITA-4893: the cashback this bill earned (0 = none). */
  cashback_cents: number;
  tip_cents: number;
  ticket: string | null;
  created_at: string;
  paid_at: string | null;
  expires_at: string;
  /** MESITA-3772: a guest's open payment is verified_at null, accepted
   *  or paid, expires_at in the future (any device finds it). Every tab is a
   *  guest's since MESITA-5456: `origin` is always "guest", kept for the app. */
  origin: "guest";
  verified_at: string | null;
  part_payment_ids: string[];
};

export type ListVisitsResult =
  | { ok: true; visits: GuestVisit[]; truncated: boolean }
  | { ok: false; error: string };

type PartRow = { id: string; bill_id: string; status: string; paid_at: string | null };

export async function listVisits(
  admin: SupabaseClient,
  consumerId: string,
  livemode: boolean,
  nowMs: number,
  /** MESITA-4595: the next page, visits created before this instant (the
   *  oldest `created_at` of the page already shown). Null: the newest. */
  before: string | null = null,
): Promise<ListVisitsResult> {
  let tabQuery = admin
    .from("pay_bills")
    .select(LIST_BILL_COLUMNS)
    .eq("consumer_id", consumerId)
    .eq("livemode", livemode)
    .eq("status", "paid");
  if (before) tabQuery = tabQuery.lt("created_at", before);
  const { data: tabData, error: tabError } = await tabQuery
    .order("created_at", { ascending: false })
    .limit(VISITS_LIMIT + 1);
  if (tabError) return { ok: false, error: `tabs: ${tabError.message}` };
  const bills = (tabData ?? []) as BillRow[];
  const ticketByTab = new Map(bills.map((b) => [b.id, { ...billTicket(b, nowMs), state: billState(b, nowMs) }]));
  const all = bills.map(billAsTab);
  const truncated = all.length > VISITS_LIMIT;
  const tabs = all.slice(0, VISITS_LIMIT);

  if (tabs.length === 0) return { ok: true, visits: [], truncated: false };

  const { data: partData, error: partError } = await admin.from("wallet_payments").select(LIST_PART_COLUMNS).in("bill_id", tabs.map((t) => t.id));
  if (partError) return { ok: false, error: `parts: ${partError.message}` };
  const partsByTab = new Map<string, PartRow[]>();
  for (const p of (partData ?? []) as PartRow[]) {
    const list = partsByTab.get(p.bill_id) ?? [];
    list.push(p);
    partsByTab.set(p.bill_id, list);
  }

  // What each bill earned, for its row (MESITA-4893). Words on a list: a failed
  // read shows the visits without them.
  const { data: backData, error: backError } = await admin.from("wallet_entries").select("bill_id, amount_cents").eq("consumer_id", consumerId).eq("kind", "cashback").in("bill_id", tabs.map((t) => t.id));
  if (backError) console.error(`[list-visits] cashback: ${backError.message}`);
  const backByTab = new Map<string, number>();
  for (const e of (backData ?? []) as Array<{ bill_id: string; amount_cents: number }>) {
    backByTab.set(e.bill_id, (backByTab.get(e.bill_id) ?? 0) + e.amount_cents);
  }

  const placesRes = await readWalletPlaces(admin, [...new Set(tabs.map((t) => t.place_id))]);
  if (!placesRes.ok) return { ok: false, error: placesRes.error };

  const visits = tabs.map((t): GuestVisit => {
    const parts = partsByTab.get(t.id) ?? [];
    const place = placesRes.places.get(t.place_id);
    return {
      tab_id: t.id,
      place: { id: t.place_id, name: place?.name ?? null, slug: place?.slug ?? null, photo_url: place?.photo ?? null },
      ...ticketByTab.get(t.id)!,
      currency: t.currency,
      bill_cents: t.bill_cents,
      cashback_cents: backByTab.get(t.id) ?? 0,
      tip_cents: t.tip_cents,
      ticket: t.ticket,
      created_at: t.created_at ?? t.paid_at ?? t.expires_at,
      paid_at: t.paid_at,
      expires_at: t.expires_at,
      origin: "guest",
      verified_at: t.verified_at ?? null,
      part_payment_ids: parts.map((p) => p.id),
    };
  });
  return { ok: true, visits, truncated };
}
