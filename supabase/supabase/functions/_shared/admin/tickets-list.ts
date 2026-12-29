// admin-tickets-list · Admin › Tickets (MESITA-7412, Pato 2026-12-18: "a
// centralized console of all the business activity but of all the places"):
// one page of views, likes, visits, vouchers, gifts or payouts, across every
// place, newest first. Each list reads the rows Business › Activity reads for
// one place; reservations have their own read (admin-reservations-list).
// Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { isPayoutCursor, type PayoutAccount, readAllPayouts } from "../business/payouts-all.ts";
import { type BillRow, billTicket } from "../bills/pay-bill.ts";
import { giftTicketStatus, voucherTicketStatus } from "../tickets/catalog.ts";
import { isUuid } from "../places/place-id.ts";
import { maskGuest } from "../wallet/mask-guest.ts";
import { NOT_TAKEN, notTaken } from "../wallet/quick-settle.ts";
import { readBonusTimes, readPlaceNames } from "./place-names.ts";

export const TICKET_LISTS = ["views", "likes", "visits", "vouchers", "gifts", "payouts"] as const;
export type TicketList = (typeof TICKET_LISTS)[number];

const PAGE = 100;

/** A visit's own columns, then the facts billTicket reads its status from. */
const BILL =
  "id, created_at, place_id, consumer_id, bill_cents, tip_cents, currency, status, deadline_at, ended_by, left_by, not_mine, charging_at, ending_at, paid_at, end_reason, cancel_reason";

type Cursor = { at: string; id: string };
type TicketsRequest = { list: TicketList; before: Cursor | null; payoutsBefore: string | null };

/** One row, whatever its list; a field its list does not have is absent. */
type TicketRow = {
  id: string;
  at: string | null;
  place: { id: string; name: string } | null;
  guest?: string;
  /** A gift's friend; null while nobody has taken it. */
  other?: string | null;
  /** A ticket catalog key, or Stripe's own word for a payout. */
  status?: string | null;
  amount_cents?: number;
  tip_cents?: number;
  bonus_cents?: number;
  currency?: string;
  voucher?: string | null;
  bank?: string | null;
  arrives?: string | null;
};

/** Pure: the body as a request, or why it is refused. The cursor reaches a
 *  PostgREST `or` string, so only a timestamp and an id ever pass. */
export function readTicketsRequest(body: unknown): TicketsRequest | { error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const list = TICKET_LISTS.find((l) => l === b.list);
  if (!list) return { error: `list must be one of ${TICKET_LISTS.join(", ")}` };
  if (b.before == null) return { list, before: null, payoutsBefore: null };
  if (list === "payouts") {
    return isPayoutCursor(b.before) ? { list, before: null, payoutsBefore: b.before } : { error: "before must be the next of the page before" };
  }
  const c = b.before as Record<string, unknown>;
  const idOk = list === "views" || list === "likes" ? /^\d{1,18}$/.test(String(c?.id)) : isUuid(c?.id);
  if (typeof c !== "object" || typeof c.at !== "string" || !/^[0-9T:.+\-Z ]+$/.test(c.at) || Number.isNaN(Date.parse(c.at)) || !idOk) {
    return { error: "before must be { at, id }" };
  }
  return { list, before: { at: c.at, id: String(c.id) }, payoutsBefore: null };
}

type Read = { rows: TicketRow[]; next: Cursor | string | null; incomplete?: boolean };

// Every list is ordered by when its row was made, then id: one key, so a row
// made while staff read is never skipped or shown twice.
// ponytail: no index on created_at alone; add one per table when a list is slow.
type Row = Record<string, unknown> & { id: string | number; created_at: string; place_id: string };

// deno-lint-ignore no-explicit-any
async function page(query: any, where: string, before: Cursor | null): Promise<{ rows: Row[]; next: Cursor | null }> {
  let q = query;
  if (before) q = q.or(`created_at.lt."${before.at}",and(created_at.eq."${before.at}",id.lt."${before.id}")`);
  const { data, error } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE + 1);
  if (error) throw new Error(`${where}: ${error.message}`);
  const all = (data ?? []) as Row[];
  const rows = all.slice(0, PAGE);
  const last = rows[rows.length - 1];
  return { rows, next: all.length > PAGE ? { at: last.created_at, id: String(last.id) } : null };
}

/** The guests' names; one without a name reads Guest, never an email. */
async function guestNames(admin: SupabaseClient, ids: Array<unknown>): Promise<(id: unknown) => string> {
  const want = [...new Set(ids.filter((v): v is string => typeof v === "string"))];
  const names = new Map<string, string>();
  for (let i = 0; i < want.length; i += 100) {
    const { data, error } = await admin.from("consumers").select("id, full_name, first_name").in("id", want.slice(i, i + 100));
    if (error) throw new Error(`guests_read: ${error.message}`);
    for (const c of (data ?? []) as Array<{ id: string; full_name: string | null; first_name: string | null }>) {
      names.set(c.id, maskGuest(c.full_name?.trim() || c.first_name, null));
    }
  }
  return (id) => (typeof id === "string" ? names.get(id) ?? "Deleted guest" : "Deleted guest");
}

async function readList(admin: SupabaseClient, list: Exclude<TicketList, "payouts">, before: Cursor | null): Promise<Read> {
  const livemode = paymentsLivemode();
  const nowMs = Date.now();
  let got: { rows: Row[]; next: Cursor | null };
  let shape: (r: Row, name: (id: unknown) => string) => Partial<TicketRow>;

  if (list === "views" || list === "likes") {
    got = await page(
      admin.from("place_events").select("id, created_at, place_id, consumer_id, anonymous_id").eq("kind", list === "views" ? "viewed" : "saved"),
      "events_read",
      before,
    );
    shape = (r, name) => ({
      // A signed-out open has no guest; its code tells one visitor from another.
      guest: r.consumer_id ? name(r.consumer_id) : `Anonymous · ${String(r.anonymous_id ?? "").replace(/-/g, "").slice(0, 6).toUpperCase()}`.replace(/ · $/, ""),
    });
  } else if (list === "visits") {
    // Bills that were paid or ended; a checkout still open is not a visit yet.
    got = await page(
      admin.from("pay_bills").select(BILL).eq("livemode", livemode)
        .or("status.in.(paid,cancelled,expired),ended_by.not.is.null,left_by.not.is.null,not_mine.is.true"),
      "bills_read",
      before,
    );
    shape = (r, name) => ({
      guest: name(r.consumer_id),
      status: billTicket(r as unknown as BillRow, nowMs).ticket_status,
      amount_cents: Number(r.bill_cents ?? 0),
      tip_cents: Number(r.tip_cents ?? 0),
      currency: String(r.currency ?? "MXN").toUpperCase(),
    });
  } else if (list === "vouchers") {
    got = await page(
      admin.from("wallet_purchases").select("id, created_at, place_id, consumer_id, status, dispute_status, paid_at, voucher, amount_cents, bonus_cents, currency, paid_by, claimed_at")
        .eq("livemode", livemode).not("paid_at", "is", null),
      "purchases_read",
      before,
    );
    const bonusAt = await readBonusTimes(admin, "admin-tickets-list", got.rows.map((r) => String(r.id)));
    shape = (r, name) => ({
      guest: notTaken(r) ? NOT_TAKEN : name(r.consumer_id),
      status: voucherTicketStatus({
        status: String(r.status),
        dispute_status: r.dispute_status as string | null,
        paid_at: r.paid_at as string | null,
        bonus_available_at: bonusAt.get(String(r.id)) ?? null,
      }, nowMs),
      amount_cents: Number(r.amount_cents),
      bonus_cents: Number(r.bonus_cents ?? 0),
      currency: String(r.currency).toUpperCase(),
      voucher: r.voucher as string | null,
    });
  } else {
    got = await page(
      admin.from("wallet_gifts").select("id, created_at, place_id, sender_id, recipient_id, status, amount_cents, currency").eq("livemode", livemode),
      "gifts_read",
      before,
    );
    shape = (r, name) => ({
      guest: name(r.sender_id),
      other: r.recipient_id ? name(r.recipient_id) : null,
      status: giftTicketStatus({ status: String(r.status) }),
      amount_cents: Number(r.amount_cents),
      currency: String(r.currency).toUpperCase(),
    });
  }

  const [places, name] = await Promise.all([
    readPlaceNames(admin, "admin-tickets-list", got.rows.map((r) => r.place_id)),
    guestNames(admin, got.rows.flatMap((r) => [r.consumer_id, r.sender_id, r.recipient_id])),
  ]);
  return {
    rows: got.rows.map((r) => ({
      id: String(r.id),
      at: r.created_at,
      place: { id: r.place_id, name: places.get(r.place_id) ?? r.place_id },
      ...shape(r, name),
    })),
    next: got.next,
  };
}

/** Payouts live in Stripe, one list per connected account: every account any
 *  place has, read together and merged newest first.
 *  ponytail: one Stripe call per account per page; store payouts from the
 *  webhook once there are more than a few dozen accounts. */
async function readPayoutList(admin: SupabaseClient, before: string | null): Promise<Read> {
  const key = paymentsStripeKey();
  if (!key) throw new Error("payments key missing");
  const livemode = paymentsLivemode();
  const [current, old] = await Promise.all([
    admin.from("place_payment_accounts").select("stripe_account_id, place_id").eq("livemode", livemode),
    admin.from("place_payment_accounts_other").select("stripe_account_id, place_id").eq("livemode", livemode).eq("status", "archived").neq("archive_reason", "not_finished"),
  ]);
  if (current.error) throw new Error(`accounts_read: ${current.error.message}`);
  if (old.error) throw new Error(`old_accounts_read: ${old.error.message}`);
  const placeOf = new Map<string, string>();
  for (const a of [...(old.data ?? []), ...(current.data ?? [])] as Array<{ stripe_account_id: string | null; place_id: string }>) {
    if (a.stripe_account_id) placeOf.set(a.stripe_account_id, a.place_id);
  }
  // A fixed order: the first account owns a cursor that names only a payout.
  const accounts: PayoutAccount[] = [...placeOf.keys()].sort().map((id) => ({ stripe_account_id: id, commerce: [] }));
  const answer = await readAllPayouts(stripeClient(key), accounts, before);
  if (answer.state === "no_account") return { rows: [], next: null };
  if (answer.state === "stripe_error") throw new Error("Stripe did not answer");
  const places = await readPlaceNames(admin, "admin-tickets-list", [...placeOf.values()]);
  return {
    rows: answer.payouts.map((p) => {
      const placeId = placeOf.get(p.account.stripe_account_id ?? "");
      return {
        id: p.id,
        at: p.created,
        place: placeId ? { id: placeId, name: places.get(placeId) ?? placeId } : null,
        status: p.status,
        amount_cents: p.amount_cents,
        currency: p.currency.toUpperCase(),
        bank: p.bank,
        arrives: p.arrival_date,
      };
    }),
    next: answer.next,
    ...(answer.incomplete ? { incomplete: true } : {}),
  };
}

export async function listTickets(admin: SupabaseClient, req: TicketsRequest): Promise<Response> {
  try {
    const r = req.list === "payouts" ? await readPayoutList(admin, req.payoutsBefore) : await readList(admin, req.list, req.before);
    return json({ ok: true, list: req.list, ...r });
  } catch (err) {
    console.error("[admin-tickets-list]", JSON.stringify({ list: req.list, error: errorMessage(err) }));
    return json({ ok: false, error: `Couldn't read ${req.list}: ${errorMessage(err)}` }, 500);
  }
}
