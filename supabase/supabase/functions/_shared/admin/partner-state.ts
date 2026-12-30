// The state of a place's Partner account (MESITA-8171), as the admin console
// shows it: the seven states of docs/diagrams/commerce-account.md. Four are
// stored (`commerce_accounts.status`). An open account reads Setting up,
// Selling or Paused, worked out here from what the server already holds:
//
//   setting up  its open account never held an approved, live capacity: the
//               place does not accept prepayments yet (commerceActivePlaces'
//               rule, the one that opens Pay Bill)
//   selling     guests can buy its credit now
//   paused      it could sell before and cannot now; `pausedBy` says why
//
// Its credit sells three ways: vouchers, bids, and Special vouchers, which use
// their own capacity. One that works is enough to read Selling.
//
// Two stops are not the place's and never read as Paused: Mesita's switch
// over every place (`buying_paused`), and a capacity that is full, which frees
// up as guests spend. Nothing here is stored, and nothing here decides a sale.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { listRowMoney } from "../business/payments-list-row.ts";
import { SETTINGS_COLUMNS, settingsFromRow } from "../business/payments-settings.ts";
import { readPlaces } from "../places/place-read.ts";
import { errorMessage } from "../core/errors.ts";
import { flagOn } from "../core/flags.ts";
import { bidCurrency } from "../wallet/bid-amounts.ts";
import { readSpecialLeftMany, specialGate } from "../wallet/special.ts";
import { inChunks } from "./read-capped.ts";

export type PartnerState = "setting_up" | "selling" | "paused" | "payment_due" | "in_collection" | "clearing" | "settled";

/** Why a Paused account cannot sell, the first that holds. */
export type PausedBy = "mesita" | "leaving" | "hidden" | "new_owner" | "guarantor" | "stripe" | "capacity" | "switched_off";

export type PartnerStanding = { state: PartnerState; pausedBy: PausedBy | null };

/** What is known about an open account's place. */
export type OpenFacts = {
  /** The account held an approved capacity that went live, ended or not. */
  everLive: boolean;
  /** Mesita stopped its sales (closing a place does too). */
  stoppedByMesita: boolean;
  /** Its owner is taking the place out of Mesita. */
  leaving: boolean;
  /** Guests see the place. */
  visible: boolean;
  /** The live signature is a former owner's. */
  newOwner: boolean;
  /** A signature is missing: the new owner's, or the guarantor's. */
  awaitingSignature: boolean;
  charges: boolean;
  /** It has live Prepaid capacity, which vouchers and bids sell from. */
  liveCapacity: boolean;
  /** The owner has a voucher switched on, or takes bids. */
  switchedOn: boolean;
  /** A guest can buy a Special voucher: it needs neither of the two above. */
  specialOnSale: boolean;
};

/** Pure: a stored status and, while it is open, its facts, as one state. */
export function partnerStanding(status: string, f: OpenFacts | undefined): PartnerStanding {
  if (status !== "open") return { state: status as PartnerState, pausedBy: null };
  if (!f?.everLive) return { state: "setting_up", pausedBy: null };
  const pausedBy: PausedBy | null = f.stoppedByMesita
    ? "mesita"
    : f.leaving
    ? "leaving"
    : !f.visible
    ? "hidden"
    : f.newOwner
    ? "new_owner"
    : f.awaitingSignature
    ? "guarantor"
    : !f.charges
    ? "stripe"
    : f.specialOnSale
    ? null
    : !f.liveCapacity
    ? "capacity"
    : !f.switchedOn
    ? "switched_off"
    : null;
  return { state: pausedBy ? "paused" : "selling", pausedBy };
}

type AccountRef = { id: string; place_id: string; number: number; status: string };

/** Each place's newest account. Pure. */
export function newestAccounts<T extends { place_id: string; number: number }>(accounts: readonly T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const a of accounts) if (a.number > (out.get(a.place_id)?.number ?? 0)) out.set(a.place_id, a);
  return out;
}

type Row = Record<string, unknown>;
type Read<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** The places a guest can buy a Special voucher at, by the capacity and the
 *  advances left. None while Special is off (`special_vouchers`). */
async function placesWithSpecial(admin: SupabaseClient, ids: string[], livemode: boolean): Promise<Set<string>> {
  const out = new Set<string>();
  if (ids.length === 0 || !(await specialGate(admin))) return out;
  for (let i = 0; i < ids.length; i += 50) {
    const left = await readSpecialLeftMany(admin, ids.slice(i, i + 50), livemode);
    for (const [id, n] of left) if (Object.values(n).some((v) => v > 0)) out.add(id);
  }
  return out;
}

/** The standing of each place's newest account. Throws on a failed read: a
 *  state is never guessed. */
export async function readPartnerStandings(
  admin: SupabaseClient,
  newest: readonly { id: string; place_id: string; status: string }[],
  livemode: boolean,
): Promise<Map<string, PartnerStanding>> {
  const open = newest.filter((a) => a.status === "open");
  const ids = open.map((a) => a.place_id);
  const rows = async <T = Row>(what: string, keys: string[], read: (chunk: string[]) => Read<T>): Promise<T[]> => {
    const { data, error } = await inChunks<T>(keys, read, 50);
    if (error) throw new Error(`${what}: ${error.message}`);
    return data;
  };
  const accountIds = open.map((a) => a.id);
  const [lines, settings, charging, places, former, leaving, awaiting, room, bidsOn, special] = await Promise.all([
    rows("place_credit_lines", accountIds, (c) =>
      admin.from("place_credit_lines").select("place_id").in("commerce_account_id", c)
        .eq("livemode", livemode).eq("status", "approved").not("accepted_at", "is", null) as unknown as Read<Row>),
    rows("place_settings", ids, (c) => admin.from("place_settings").select(`place_id, ${SETTINGS_COLUMNS}`).in("place_id", c) as unknown as Read<Row>),
    rows("place_payment_accounts", ids, (c) =>
      admin.from("place_payment_accounts").select("place_id").in("place_id", c).eq("livemode", livemode).eq("charges_enabled", true) as unknown as Read<Row>),
    rows("places", ids, (c) => readPlaces(admin, "id, currency", { guestVisible: true }).in("id", c) as unknown as Read<Row>),
    rows("loyalty_cards_contracts", accountIds, (c) =>
      admin.from("loyalty_cards_contracts").select("place_id").in("commerce_account_id", c).is("ended_at", null).eq("owner_current", false) as unknown as Read<Row>),
    rows("place_handovers", ids, (c) => admin.from("place_handovers").select("place_id").in("place_id", c).not("closing_at", "is", null) as unknown as Read<Row>),
    rows<string>("places_awaiting_signature", ids, (c) => admin.rpc("places_awaiting_signature", { p_place_ids: c }) as unknown as Read<string>),
    rows("place_credit_room_batch", ids, (c) => admin.rpc("place_credit_room_batch", { p_place_ids: c, p_livemode: livemode }) as unknown as Read<Row>),
    ids.length > 0 ? flagOn(admin, "bids") : false,
    placesWithSpecial(admin, ids, livemode),
  ]);
  const has = (list: Row[]) => new Set(list.map((r) => String(r.place_id)));
  const everLive = has(lines);
  const charges = has(charging);
  const newOwner = has(former);
  const closing = has(leaving);
  const waits = new Set(awaiting);
  const live = has(room.filter((r) => Number(r.limit_cents ?? 0) > 0));
  const visible = new Set(places.map((p) => String(p.id)));
  const bidMoney = new Set(places.filter((p) => bidCurrency(p.currency) !== null).map((p) => String(p.id)));
  const settingsOf = new Map(settings.map((r) => [String(r.place_id), settingsFromRow(r)]));
  return new Map(newest.map((a) => {
    const id = a.place_id;
    const s = settingsOf.get(id);
    // The bid doors' own rule: they never read the voucher switches.
    const takesBids = bidsOn && s?.bids === true && s.stripe_payments && bidMoney.has(id);
    return [
      id,
      partnerStanding(a.status, {
        everLive: everLive.has(id),
        stoppedByMesita: s?.admin_vouchers_off === true,
        leaving: closing.has(id),
        visible: visible.has(id),
        newOwner: newOwner.has(id),
        awaitingSignature: waits.has(id),
        charges: charges.has(id),
        liveCapacity: live.has(id),
        switchedOn: takesBids || listRowMoney(s, true).vouchers_on_sale,
        // Accept Stripe Payments and Mesita Prepayments stop Special too.
        specialOnSale: special.has(id) && !!s && s.stripe_payments && s.prepayments,
      }),
    ];
  }));
}

/** Rows that name a place, each with the standing of its newest account
 *  (Approvals › Signals). A failed read answers `partner: null`: the row still
 *  shows, with its state unknown. */
export async function withPartnerStandings<T extends { place_id: string }>(
  admin: SupabaseClient,
  places: readonly T[],
  livemode: boolean,
): Promise<(T & { partner: PartnerStanding | null })[]> {
  let standings = new Map<string, PartnerStanding>();
  try {
    const { data, error } = await inChunks<AccountRef>(
      [...new Set(places.map((p) => p.place_id))],
      (c) => admin.from("commerce_accounts").select("id, place_id, number, status").in("place_id", c) as unknown as Read<AccountRef>,
      50,
    );
    if (error) throw new Error(`commerce_accounts: ${error.message}`);
    standings = await readPartnerStandings(admin, [...newestAccounts(data).values()], livemode);
  } catch (err) {
    console.error("[partner-state]", errorMessage(err));
  }
  return places.map((p) => ({ ...p, partner: standings.get(p.place_id) ?? null }));
}
