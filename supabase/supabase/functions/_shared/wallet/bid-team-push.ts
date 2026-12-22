// A PLACE'S TEAM HEARS ABOUT A BID (MESITA-6545; Pato, 2026-12-09: the
// owner's alert is a phone notification). For each bid sent to a place,
// every live seat of that place with "New bid" on gets ONE push, at the start
// (MESITA-7662: a fixed bid lives 10 minutes and its bonus never moves):
//
//   1  at the start                "New bid · 10 minutes to accept"
//
// A bid of the falling model (sent before MESITA-7662, decay above 0) keeps
// its three stages:
//
//   1  at the start                "New bid · MX$1,000 at 50% · 60 minutes"
//   2  halfway down the fall       "Bid now at 35% · MX$1,350 credit"
//      (bonus <= start - trunc((start - floor) / 2): 35%, minute 30)
//   3  in the last 5 minutes       "Last 5 minutes: MX$1,000 at 22.5%"
//      (from minute 55, counted from expires_at; the bonus reaches 20% as
//      the bid ends: MESITA-6762, MESITA-6953)
//
// THE RULES
//   · Only the cron sends (cron-bid-pushes, every minute, job push-bids).
//     consumer-bid-send does not: the first push arrives within a minute.
//   · Behind the `bids` flag (off: nothing is listed or written) and the
//     admin console's switch bid_team (../notifications/policy.ts). Both are
//     read once per tick.
//   · Who: only the seats that can accept (MESITA-6771, MESITA-6944): the
//     place's owner and editors, and a viewer seat held by Mesita staff
//     (super_admins.user_id), the same people business-bid-accept lets
//     through (canEdit). Each live
//     seat (place_members, revoked_at null) still needs its own New bid
//     switch on (../business/team-push.ts); never the guest who bid; one
//     person on two teams named in one bid hears each stage once.
//   · Once per bid, place and stage: SQL wallet_bid_team_push_claim takes the
//     try (at most 3) and only while the bid is live, before its time, and
//     the stage is the one due now; wallet_bid_team_push_done writes it down.
//     A late tick sends only the highest stage due; the lower ones are closed
//     skipped (wallet_bid_team_pushes_due), so a stale "New bid" never
//     follows the halfway push.
//   · Recipients and their devices are read before the claim. Nobody to tell
//     closes the row no_device, with no retry. The bid's status is read again
//     just before Expo is called: a bid accepted meanwhile gets nothing.
//   · The amounts are the bid's own numbers, written by moneyLabel. The
//     payload's data is { kind: "bid_team", place_id, bid_id }: never an
//     amount, a token or a link. The phone opens Business › Bids on that bid.
//   · A database or claim failure is an error (the EF answers 500); Expo
//     missing a push is not (the try is released and the next tick retries).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readFlags } from "../core/flags.ts";
import { moneyLabel } from "../core/money-label.ts";
import { teamSwitchesFrom } from "../business/team-push.ts";
import { readPlaces } from "../places/place-read.ts";
import { pushAllowed } from "../notifications/policy.ts";
import {
  expoPost,
  type Languages,
  type MemberDevices,
  membersDevices,
  membersLanguages,
  type Post,
  type PushMessage,
  sendToMembers,
} from "../notifications/push.ts";
import { type PushLocale, pushText } from "../notifications/push-text.ts";
import { bidBonusBps, bidBonusCents } from "./bid-view.ts";

type BidTeamStage = 1 | 2 | 3;

/** Stage 3 starts when this many minutes or fewer are left. */
export const LAST_MINUTES = 5;
/** At most this many pushes a tick; the rest wait for the next. */
export const DUE_PER_TICK = 200;
/** At most this many bids are worked on at once. */
const CONCURRENCY = 10;

/** The numbers of a bid this file reads. */
export type TeamBid = {
  id: string;
  consumer_id: string | null;
  status: string;
  currency: string;
  amount_cents: number;
  start_bps: number;
  floor_bps: number;
  decay_bps_per_min: number;
  expires_at: string;
  created_at: string;
};

const TEAM_BID_COLUMNS =
  "id, consumer_id, status, currency, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, created_at";

/** The highest stage due at `nowMs`: the twin of SQL
 *  wallet_bid_team_stage_due. Pure. */
export function bidTeamStageDue(bid: TeamBid, nowMs: number): BidTeamStage {
  // MESITA-7662: a fixed bid (no fall) is told once, "New bid".
  if (bid.decay_bps_per_min === 0) return 1;
  const left = Date.parse(bid.expires_at) - nowMs;
  if (left <= LAST_MINUTES * 60_000) return 3;
  const line = bid.start_bps - Math.trunc((bid.start_bps - bid.floor_bps) / 2);
  return bidBonusBps(bid, nowMs) <= line ? 2 : 1;
}

/** A bonus in basis points as a whole percent, rounded down: 6000 → "60%". */
function percentText(bps: number): string {
  return `${Math.floor(bps / 100)}%`;
}

/** One stage's push in one language, from the bid's own numbers at `nowMs`.
 *  The title is the place's name, "Mesita" when it has none. Pure. */
export function bidTeamMessage(
  stage: BidTeamStage,
  bid: TeamBid,
  placeName: string | null,
  placeId: string,
  nowMs: number,
  locale: PushLocale,
): PushMessage {
  const bps = bidBonusBps(bid, nowMs);
  const currency = bid.currency.toUpperCase();
  const amount = moneyLabel(bid.amount_cents, currency);
  const percent = percentText(bps);
  const credit = moneyLabel(bid.amount_cents + bidBonusCents(bid.amount_cents, bps), currency);
  const minutes = String(Math.max(1, Math.ceil((Date.parse(bid.expires_at) - nowMs) / 60_000)));
  const key = stage === 1 ? "bid.team_new" : stage === 2 ? "bid.team_sixty" : "bid.team_last";
  const name = placeName?.trim();
  return {
    title: name ? name : "Mesita",
    body: pushText(locale, key, { amount, percent, credit, minutes }),
    data: { kind: "bid_team", place_id: placeId, bid_id: bid.id },
  };
}

/** One row of the due list. */
type DueRow = { bid_id: string; place_id: string; stage: BidTeamStage };

/** What one tick read once. */
type Tick = { languages: boolean; post: Post; now: () => number };

/** How one stage for one place went. */
type StageOutcome = "sent" | "no_device" | "missed" | "skipped" | "error";

async function readTeamBid(admin: SupabaseClient, bidId: string): Promise<TeamBid | null> {
  const { data, error } = await admin.from("wallet_bids").select(TEAM_BID_COLUMNS).eq("id", bidId).maybeSingle();
  if (error) throw new Error(`wallet_bids: ${error.message}`);
  return (data as TeamBid | null) ?? null;
}

function isLive(bid: TeamBid | null, nowMs: number): bid is TeamBid {
  return !!bid && bid.status === "live" && Date.parse(bid.expires_at) > nowMs;
}

/** One live seat as teamRecipients reads it. */
type SeatRow = { consumer_id?: string | null; role?: string | null; notify?: unknown };

/** Who of these seats hears a bid push: a seat that can accept (the owner,
 *  an editor, or Mesita staff in `staff`) with its New bid switch on, never
 *  the guest who bid. A viewer who is not staff never hears it: Accept would
 *  answer viewer_only (MESITA-6944). Pure. */
export function bidRecipientsFrom(rows: SeatRow[], staff: ReadonlySet<string>, bidderId: string | null): string[] {
  const out = new Set<string>();
  for (const row of rows) {
    if (!row.consumer_id || row.consumer_id === bidderId) continue;
    if (row.role !== "owner" && row.role !== "editor" && !staff.has(row.consumer_id)) continue;
    if (teamSwitchesFrom(row.notify).new_bid) out.add(row.consumer_id);
  }
  return [...out];
}

/** The members of a place's team who get a New bid push, read now: live
 *  seats that can accept, switch on, never the guest who bid. */
export async function teamRecipients(admin: SupabaseClient, placeId: string, bidderId: string | null): Promise<string[]> {
  const { data, error } = await admin
    .from("place_members")
    .select("consumer_id, role, notify")
    .eq("place_id", placeId)
    .is("revoked_at", null);
  if (error) throw new Error(`place_members: ${error.message}`);
  const rows = (data ?? []) as SeatRow[];
  // Mesita staff on a viewer seat can accept too: read only those ids.
  const viewers = rows.filter((r) => r.role !== "owner" && r.role !== "editor" && r.consumer_id).map((r) => r.consumer_id as string);
  const staff = new Set<string>();
  if (viewers.length > 0) {
    const sa = await admin.from("super_admins").select("user_id").in("user_id", viewers);
    if (sa.error) throw new Error(`super_admins: ${sa.error.message}`);
    for (const r of (sa.data ?? []) as { user_id?: string | null }[]) if (r.user_id) staff.add(r.user_id);
  }
  return bidRecipientsFrom(rows, staff, bidderId);
}

async function placeName(admin: SupabaseClient, placeId: string): Promise<string | null> {
  const { data, error } = await (readPlaces(admin, "id, name").eq("id", placeId).maybeSingle() as unknown as PromiseLike<
    { data: { name?: string | null } | null; error: { message: string } | null }
  >);
  if (error) return null;
  return data?.name ?? null;
}

async function done(admin: SupabaseClient, row: DueRow, outcome: "sent" | "no_device" | "released"): Promise<void> {
  const { error } = await admin.rpc("wallet_bid_team_push_done", {
    p_bid_id: row.bid_id,
    p_place_id: row.place_id,
    p_stage: row.stage,
    p_outcome: outcome,
  });
  if (error) throw new Error(`wallet_bid_team_push_done: ${error.message}`);
}

/** One stage of one bid for one place. `told` holds the members already
 *  pushed this stage of this bid through another place; the ones pushed here
 *  are added. Throws only on a database or claim failure. */
export async function pushBidStage(
  admin: SupabaseClient,
  row: DueRow,
  tick: Tick,
  told: Set<string> = new Set(),
): Promise<StageOutcome> {
  const bid = await readTeamBid(admin, row.bid_id);
  if (!isLive(bid, tick.now())) return "skipped";

  // Recipients first, so a team with nobody to tell takes no try.
  const members = (await teamRecipients(admin, row.place_id, bid.consumer_id)).filter((id) => !told.has(id));
  const devices: MemberDevices = members.length > 0 ? (await membersDevices(admin, members)) ?? fail("consumer_push_tokens") : new Map();

  const claim = await admin.rpc("wallet_bid_team_push_claim", {
    p_bid_id: row.bid_id,
    p_place_id: row.place_id,
    p_stage: row.stage,
  });
  if (claim.error) throw new Error(`wallet_bid_team_push_claim: ${claim.error.message}`);
  if (claim.data !== true) return "skipped";

  if (devices.size === 0) {
    await done(admin, row, "no_device");
    return "no_device";
  }

  // The bid may have been accepted while the recipients were read.
  const fresh = await readTeamBid(admin, row.bid_id);
  if (!isLive(fresh, tick.now())) {
    await done(admin, row, "released");
    return "skipped";
  }

  const ids = [...devices.keys()];
  const languages: Map<string, Languages> = await membersLanguages(admin, ids, tick.languages);
  const name = await placeName(admin, row.place_id);
  const nowMs = tick.now();
  const { sent } = await sendToMembers(
    admin,
    devices,
    languages,
    (locale) => bidTeamMessage(row.stage, fresh, name, row.place_id, nowMs, locale),
    tick.post,
  );
  await done(admin, row, sent ? "sent" : "released");
  if (!sent) {
    console.error("[bid-team-push] Expo took no push", JSON.stringify({ bid_id: row.bid_id, place_id: row.place_id, stage: row.stage }));
    return "missed";
  }
  for (const id of ids) told.add(id);
  return "sent";
}

function fail(what: string): never {
  throw new Error(`${what}: read failed`);
}

/** How a tick went. `errors` holds database and claim failures only. */
type BidPushReport = { due: number; sent: number; no_device: number; missed: number; skipped: number; errors: string[] };

type BidPushDeps = { livemode: boolean; post?: Post; now?: () => number; limit?: number };

/** One tick of cron-bid-pushes: with the `bids` flag and the bid_team switch
 *  on, every push owed now, the places of one bid one after another (so a
 *  person on two teams hears each stage once), at most CONCURRENCY bids at
 *  once. Never throws. */
export async function runBidPushes(admin: SupabaseClient, deps: BidPushDeps): Promise<BidPushReport> {
  const report: BidPushReport = { due: 0, sent: 0, no_device: 0, missed: 0, skipped: 0, errors: [] };
  try {
    const flags = await readFlags(admin);
    if (!flags.bids) return report;
    if (!(await pushAllowed(admin, "bid_team"))) return report;
    const tick: Tick = { languages: flags.guest_language === true, post: deps.post ?? expoPost, now: deps.now ?? Date.now };

    const { data, error } = await admin.rpc("wallet_bid_team_pushes_due", {
      p_livemode: deps.livemode,
      p_limit: deps.limit ?? DUE_PER_TICK,
    });
    if (error) {
      report.errors.push(`wallet_bid_team_pushes_due: ${error.message}`);
      return report;
    }
    const rows = ((data ?? []) as DueRow[]).map((r) => ({ ...r, stage: Number(r.stage) as BidTeamStage }));
    report.due = rows.length;

    // One group per bid and stage, worked through in order.
    const groups = new Map<string, DueRow[]>();
    for (const r of rows) {
      const key = `${r.bid_id}:${r.stage}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const queue = [...groups.values()];
    const worker = async () => {
      for (let group = queue.shift(); group; group = queue.shift()) {
        const told = await alreadyTold(admin, group[0]).catch((err) => {
          report.errors.push(String(err instanceof Error ? err.message : err));
          return null;
        });
        if (!told) continue;
        for (const r of group) {
          try {
            const outcome = await pushBidStage(admin, r, tick, told);
            if (outcome === "sent") report.sent += 1;
            else if (outcome === "no_device") report.no_device += 1;
            else if (outcome === "missed") report.missed += 1;
            else report.skipped += 1;
          } catch (err) {
            report.errors.push(err instanceof Error ? err.message : String(err));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  } catch (err) {
    report.errors.push(err instanceof Error ? err.message : String(err));
  }
  return report;
}

/** The members already told this stage of this bid through another place, in
 *  an earlier tick: the recipients of every place whose row for it reads
 *  sent. */
async function alreadyTold(admin: SupabaseClient, row: DueRow): Promise<Set<string>> {
  const told = new Set<string>();
  const { data, error } = await admin
    .from("wallet_bid_team_pushes")
    .select("place_id")
    .eq("bid_id", row.bid_id)
    .eq("stage", row.stage)
    .eq("outcome", "sent");
  if (error) throw new Error(`wallet_bid_team_pushes: ${error.message}`);
  const places = ((data ?? []) as { place_id: string }[]).map((r) => r.place_id).filter((id) => id !== row.place_id);
  if (places.length === 0) return told;
  const bid = await readTeamBid(admin, row.bid_id);
  for (const placeId of places) {
    for (const id of await teamRecipients(admin, placeId, bid?.consumer_id ?? null)) told.add(id);
  }
  return told;
}
