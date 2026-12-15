// cron-reservations-retry · the sweep (MESITA-5448): every step the
// cron runs, in its load-bearing order (see the function's header), then the
// wakes that hand due errands back to internal-reservation-call-place.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { EFEnv } from "../core/auth.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { readReservationsConfig } from "./reservations-config.ts";
import {
  closeUnansweredChanges,
  expireStalePending,
  expireUnansweredChanges,
  expireParkedOutOfTime,
  expireUnconfirmed,
  hasLiveWork,
  reapUnplacedClaims,
  readTicketsAmong,
  releaseIdleClaims,
  skipMootNotices,
  skipMootReminders,
  writeReservation,
} from "./reservation-doc.ts";
import { NOTICE_KINDS, owedNotice, type ReservationPatch } from "./reservation-shape.ts";
import { validateReservationPatch } from "./reservation-validate.ts";
import { callsOfKind } from "./reservation-legs-read.ts";
import { deadEndOutcome, deadEndPatch, notBookedCall } from "./reservation-dead-end.ts";
import { parkedOutOfTime, pastExpiryLine } from "./reservation-retry.ts";
import {
  OPEN_OFFER_MATCH,
  type OfferTicket,
  releaseUnansweredOffer,
} from "./reservation-negotiation.ts";
import { placeZone } from "../core/local-time.ts";
import { keepOriginalPatch } from "./reservation-change.ts";
import { CALL_FIELDS, type CallKind, type CallRow } from "./reservation-split.ts";
import { MOOT_NOTICE_PATCH, MOOT_REMINDER_PATCH } from "./call-log.ts";

import { fetchConversation, resolveElevenLabsKey } from "../integrations/elevenlabs/elevenlabs.ts";
import {
  applyCallResult,
  NOT_BOOKED_STATES,
  supabaseOutcomeStore,
} from "./reservation-call-outcome.ts";
import { type CallResult, giveUp, readConversation } from "./call-result.ts";
import {
  AWAITING,
  IN_FLIGHT,
  type OutcomeTicket,
  OUTCOME_TICKET_COLUMNS,
} from "./call-outcome-legs.ts";
import {
  callPlacedAt,
  owedCallStep,
  REAP_UNPLACED,
  STALE_CLAIM_MS,
} from "./call-outcome-sweep.ts";

/** Throws if the patch fails validateReservationPatch — every bulk sweep
 * below hardcodes its own patch, so a validation failure here means the
 * literal patch itself is wrong, not bad caller input; fail loud. */
function validated(patch: Record<string, unknown>): Record<string, unknown> {
  const res = validateReservationPatch(patch);
  if (!res.ok) throw new Error(`reservation-retries: invalid patch — ${res.error}`);
  return res.patch;
}

// The backstop only (step 1): the protocol's own line is before the table's
// time, retry.expireBeforeMinutes. Mirrors the app's passed-grace window.
const EXPIRE_AFTER_MS = 4 * 3600_000;

/** A ticket the expiry pass ended, as its guest call reads it. */
type SweptEnd = {
  id: string;
  consumer_notify?: string | null;
  reserved_at?: string | null;
};

/**
 * The guest call a swept end owes (MESITA-5920): the expiry pass writes one
 * patch for many tickets, so a2's `not_booked` call for a guest who chose
 * App + call is scheduled on each ended ticket afterwards, by the same rule
 * as every other end without a table (notBookedCall). Due at the sweep's own
 * minute, so the wakes below ring it in this sweep; held to 09:00 outside
 * the guest window; none at or after the table's time.
 */
export function sweptEndCall(
  t: SweptEnd,
  zone: string | null,
  reason: string,
  now: Date,
): Record<string, unknown> | null {
  const call = notBookedCall(
    deadEndOutcome("expired"),
    { consumerNotify: t.consumer_notify, zone, reservedAt: t.reserved_at, now },
    reason,
  );
  return call?.patch ?? null;
}

/** One sweep over every parked leg, at most `limit` rows per step. */
export async function sweepReservations(
  admin: SupabaseClient,
  env: EFEnv,
  limit: number,
): Promise<Response> {
  const nowIso = new Date().toISOString();
  const expiryFloor = new Date(Date.now() - EXPIRE_AFTER_MS).toISOString();
  const staleClaim = new Date(Date.now() - STALE_CLAIM_MS).toISOString();
  const failed: Array<{ id: string; intent: string; error: string }> = [];

  // Every step below acts only on live work, so ask once: ~17 statements a
  // minute on an idle reservation table made 1.2M scans of a 30-row table
  // (MESITA-5451). (An
  // idle reminder on a past table waits for the next live minute to be marked
  // skipped; nothing reads it meanwhile.)
  if (!(await hasLiveWork(admin))) return json({ ok: true, idle: true });

  // The retry numbers decide who expires (step 1) and the config gates the
  // reminder wakes (step 4). A failed read stops the sweep here, as every
  // other failed read in it does: nothing ends and nothing is woken by the
  // seeds in place of what Admin › Reservations saved, and the next minute
  // reads again (MESITA-5641).
  const cfgRead = await readReservationsConfig(admin);
  if (!cfgRead.ok) throw new Error(`reservations config read failed: ${cfgRead.error}`);
  const cfg = cfgRead.config;

  const store = supabaseOutcomeStore(admin, env, "cron-reservations-retry");
  const now = new Date(nowIso);

  // deno-lint-ignore no-explicit-any
  const dueIds = async (q: any): Promise<string[]> => {
    const { data, error } = await q;
    if (error) throw new Error(`reservation_calls read failed: ${error.message}`);
    return ((data ?? []) as CallRow[]).map((c) => c.reservation_id);
  };
  /** A kind's calls due by now (soonest first), kept to the tickets `where`
   *  admits, at most `limit`, in due order. */
  const dueTickets = async (
    _kind: CallKind,
    // deno-lint-ignore no-explicit-any
    calls: any,
    // deno-lint-ignore no-explicit-any
    where: (q: any) => any,
  ): Promise<string[]> => {
    // Paged: a bare read stops at the API's row cap and would hide the rest.
    const order: string[] = [];
    for (let from = 0;; from += 1000) {
      const { data, error } = await calls
        .not("next_at", "is", null)
        .lte("next_at", nowIso)
        .order("next_at", { ascending: true })
        .order("reservation_id", { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error(`reservation_calls read failed: ${error.message}`);
      const page = (data ?? []) as CallRow[];
      order.push(...page.map((c) => c.reservation_id));
      if (page.length < 1000) break;
    }
    const kept = new Set(
      (await readTicketsAmong<{ id: string }>(admin, order, "id", where)).map((t) => t.id),
    );
    return order.filter((id) => kept.has(id)).slice(0, limit);
  };
  const legKind = (statusField: string): CallKind => {
    const leg = CALL_FIELDS[statusField];
    if (!leg) throw new Error(`${statusField} is not a call status`);
    return leg[0];
  };

  // ── 0 · Offers nobody took: release the place, end the ticket ─────────────
  // Few rows (open counter-offers only); each deadline needs the place's zone.
  const offerIds = await dueIds(callsOfKind(admin, "attempt").eq("status", OPEN_OFFER_MATCH.attempts_state));
  const offerRows = await readTicketsAmong<OfferTicket & OutcomeTicket>(
    admin,
    offerIds,
    "id, consumer_id, reference_code, reserved_at, place_id, state, attempts_state, reported_verdict, alternatives, consumer_notify",
    (q) =>
      q.eq("status", OPEN_OFFER_MATCH.state)
        .eq("reported_verdict", OPEN_OFFER_MATCH.reported_verdict)
        .order("reserved_at", { ascending: true })
        .limit(limit),
  );
  let offersReleased = 0;
  for (const row of offerRows) {
    try {
      const place = row.place_id ? await store.place(row.place_id) : null;
      const released = await releaseUnansweredOffer(
        {
          write: async (patch) => {
            const res = await writeReservation(admin, {
              mode: "update",
              id: row.id,
              patch: patch as ReservationPatch,
              match: { ...OPEN_OFFER_MATCH },
              select: "id",
            });
            return res.ok && !!res.row;
          },
          notify: (outcome) => store.notify(row, place, outcome),
        },
        row,
        placeZone(place),
        now,
      );
      if (released) offersReleased++;
    } catch (e) {
      failed.push({ id: row.id, intent: "offer_release", error: e instanceof Error ? e.message : String(e) });
    }
  }

  // ── 0b · Changes nobody answered: keep the table, tell the place ──────────
  // A confirmed table with no notice owed gets the change_declined notice;
  // any other open proposal past its deadline just closes.
  const { data: changeRows, error: changeErr } = await expireUnansweredChanges(
    admin,
    validated(keepOriginalPatch("expired", "none", new Date(nowIso))),
    nowIso,
  );
  if (changeErr) failed.push({ id: "*", intent: "expire_unanswered_changes", error: changeErr });
  const { data: changeClosedRows, error: changeClosedErr } = await closeUnansweredChanges(
    admin,
    validated(keepOriginalPatch("expired", "running", new Date(nowIso))),
    nowIso,
  );
  if (changeClosedErr) failed.push({ id: "*", intent: "close_unanswered_changes", error: changeClosedErr });

  // ── 1 · Expiry: end the tickets the protocol stops trying, FIRST ───────────
  // The retry protocol's last line (reservation-retry.ts, MESITA-5563): a
  // ticket still waiting on a retry `expireBeforeMinutes` before the table's
  // time ends as expired, before the wakes below can ring it again. A table
  // the place still holds from before a move is released by its notice.
  const lead = cfg.retry.expireBeforeMinutes;
  const unconfirmedReason = `expired: not confirmed ${lead} min before the table's time`;
  const outOfTimeReason = `expired: the next try would ring less than ${lead} min before the table's time`;
  const { data: unconfirmedRows, error: unconfirmedErr } = await expireUnconfirmed(
    admin,
    validated(deadEndPatch("expired", unconfirmedReason)),
    validated(owedNotice("place_cancel")),
    new Date(now.getTime() + lead * 60_000).toISOString(),
    (t) => pastExpiryLine(t, lead, now),
  );
  if (unconfirmedErr) failed.push({ id: "*", intent: "expire_unconfirmed", error: unconfirmedErr });
  // A ticket parked on a try that falls past that line ends now, not when
  // the line comes: no call can still be made in time, and the guest should
  // not read Pending until then (MESITA-5640). The outcome path does not park
  // such a try; this catches a try parked before a lead was raised on
  // Admin › Reservations.
  const { data: outOfTimeRows, error: outOfTimeErr } = await expireParkedOutOfTime(
    admin,
    validated(deadEndPatch("expired", outOfTimeReason)),
    validated(owedNotice("place_cancel")),
    (t) => parkedOutOfTime(t, lead),
  );
  if (outOfTimeErr) failed.push({ id: "*", intent: "expire_out_of_time", error: outOfTimeErr });
  // The backstop: any pending ticket whose table's time passed 4 h ago
  // (parked on an outage clock, never launched, or left 'running' by a run
  // that died: no call is on the line that long after the table, MESITA-5564).
  const { data: staleRows, error: staleErr } = await expireStalePending(
    admin,
    validated(deadEndPatch(
      "expired",
      "expired: the reserved time passed while still unconfirmed",
    )),
    expiryFloor,
  );
  if (staleErr) failed.push({ id: "*", intent: "expire_stale_pending", error: staleErr });
  const expRows = [...(unconfirmedRows ?? []), ...(outOfTimeRows ?? []), ...(staleRows ?? [])];
  // A dead end tells the guest (_shared/reservations/reservation-dead-end.ts).
  const expired = expRows as Array<
    { id: string; consumer_id: string; reference_code: string | null; place_id: string | null }
  >;
  // A guest who chose App + call also hears it from a2 (MESITA-5920). The
  // backstop's tables are 4 h behind us, so only the two line ends can owe
  // one; their guests' choice is read once for all of them.
  const reasonOf = new Map<string, string>([
    ...(unconfirmedRows ?? []).map((t) => [t.id, unconfirmedReason] as [string, string]),
    ...(outOfTimeRows ?? []).map((t) => [t.id, outOfTimeReason] as [string, string]),
  ]);
  let guests = new Map<string, SweptEnd>();
  try {
    guests = new Map(
      (await readTicketsAmong<SweptEnd>(admin, [...reasonOf.keys()], "id, consumer_notify, reserved_at"))
        .map((g) => [g.id, g]),
    );
  } catch (e) {
    failed.push({ id: "*", intent: "expired_guest_call", error: e instanceof Error ? e.message : String(e) });
  }
  const guestCalls = { scheduled: 0 };
  for (const t of expired) {
    // A failed place read only costs the row its name and photo.
    const place = t.place_id ? await store.place(t.place_id).catch(() => null) : null;
    const reason = reasonOf.get(t.id);
    const guest = guests.get(t.id);
    const call = reason && guest ? sweptEndCall(guest, placeZone(place), reason, now) : null;
    if (call) {
      // Only on the end this sweep wrote: a ticket that moved on is left alone.
      const res = await writeReservation(admin, {
        mode: "update",
        id: t.id,
        patch: call as ReservationPatch,
        match: { state: deadEndOutcome("expired"), callback_state: "skipped" },
        select: "id",
      });
      if (res.ok && res.row) guestCalls.scheduled++;
      else if (!res.ok && res.code !== "PGRST116") {
        failed.push({ id: t.id, intent: "expired_guest_call", error: res.error });
      }
    }
    await store.notify(t as unknown as OutcomeTicket, place, deadEndOutcome("expired"));
  }

  // ── 2 · Moot notices: nobody needs a release call about a passed slot ──────
  // Each note lands on its own leg's call only (MESITA-5562, call-log.ts):
  // the booking call keeps the line that says why the ticket ended.
  const { data: mootRows, error: mootErr } = await skipMootNotices(
    admin,
    validated({ ...MOOT_NOTICE_PATCH }),
    expiryFloor,
  );
  if (mootErr) failed.push({ id: "*", intent: "skip_moot_notices", error: mootErr });

  const { data: mootReminderRows, error: mootReminderErr } = await skipMootReminders(
    admin,
    validated({ ...MOOT_REMINDER_PATCH }),
    expiryFloor,
  );
  if (mootReminderErr) failed.push({ id: "*", intent: "skip_moot_reminders", error: mootReminderErr });

  // ── 3 · Reaper: zombie claims self-heal here ───────────────────────────────
  // A claim 10 min old whose call was never placed, or a leg in flight with
  // no claim time at all (MESITA-5564): back to 'scheduled', due now.
  const reaped: Record<string, number> = {};
  for (const rule of REAP_UNPLACED) {
    const due = rule.leg === "book"
      ? { next_attempt_at: nowIso }
      : rule.leg === "callback"
      ? { callback_next_attempt_at: nowIso }
      : rule.leg === "notice"
      ? { notice_next_at: nowIso }
      : { reminder_at: nowIso };
    const { data } = await reapUnplacedClaims(
      admin,
      validated({
        ...rule.patch,
        ...due,
        last_call_state: "run reaped — its worker died before the call was placed; resuming",
      }),
      rule,
      staleClaim,
    );
    reaped[rule.leg] = (data ?? []).length;
  }

  // ── 3b · Owed outcomes: a placed call is read once per sweep ─────────────
  // From the first sweep after it was placed (MESITA-5564): a call that ended
  // with no webhook stops reading as running within the minute, not after 10.
  // A result still unreadable 30 min after the claim is given up WITH its
  // reason; a booking call then counts as an unanswered attempt (MESITA-5561).
  // A call with no claim time is read too, on the clock of its own log row.
  const owed = { due: 0, applied: 0, waiting: 0 };
  const elevenKey = await resolveElevenLabsKey();
  for (const leg of Object.keys(AWAITING) as Array<keyof typeof AWAITING>) {
    const a = AWAITING[leg];
    const awaitingIds = await dueIds(
      callsOfKind(admin, legKind(a.field)).eq("status", a.state).not("conversation_id", "is", null),
    );
    const rows = await readTicketsAmong<OutcomeTicket>(
      admin,
      awaitingIds,
      OUTCOME_TICKET_COLUMNS,
      // Oldest claim first; a call with no claim time before all of them.
      (q) => q.order("claimed_at", { ascending: true, nullsFirst: true }).limit(limit),
    );
    for (const row of rows) {
      owed.due++;
      const conv = String((row as unknown as Record<string, unknown>)[a.conv]);
      let result: CallResult | null = null;
      // Why this sweep could not read the result, kept for the give-up.
      let unread = "no ElevenLabs key to read the call";
      if (elevenKey?.startsWith("sk_")) {
        const got = await fetchConversation(elevenKey, conv);
        if (got.ok) {
          result = readConversation(got.body);
          unread = `status ${result.status} never final`;
        } else {
          unread = `read failed: ${got.error}`;
          console.error(`[reservation-retries] read ${conv} failed: ${got.error}`);
        }
      }
      if (!result?.final) {
        if (owedCallStep(row.claimed_at, Date.now(), callPlacedAt(row, leg)) === "read") {
          owed.waiting++;
          continue;
        }
        console.error(`[reservation-retries] ${leg} call ${conv} on ${row.id} given up: ${unread}`);
        result = giveUp(unread);
      }
      try {
        const applied = await applyCallResult(store, conv, result);
        if (applied.applied) owed.applied++;
      } catch (e) {
        failed.push({ id: row.id, intent: `outcome:${leg}`, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  // ── 3c · Idle claims: no call in flight, no claim time ────────────────────
  // claimed_at is the clock of a call being dialed or on the line. The outcome
  // door clears it; this clears what a run left behind without passing that
  // door (a dead end, a parked retry, the expiry above), MESITA-5564. At most
  // `limit` per sweep, oldest claim first, without stamping updated_at
  // (MESITA-5851): a backlog drains over the next minutes.
  const { data: releasedRows, error: releaseErr } = await releaseIdleClaims(
    admin,
    Object.values(IN_FLIGHT),
    limit,
  );
  if (releaseErr) failed.push({ id: "*", intent: "release_claims", error: releaseErr });

  // ── 4 · Wakes ──────────────────────────────────────────────────────────────
  // Sequential on purpose: each engine call acks early (its legs run in the
  // background), so these loops are cheap, and a serial walk keeps a burst of
  // due tickets from opening a pile of simultaneous outbound calls.
  const wake = async (
    ids: string[],
    intent: "book" | "callback_retry" | "cancel_notice" | "reminder",
  ) => {
    let woken = 0;
    for (const id of ids) {
      const res = await invokeInternalCaller(
        env,
        "cron-reservations-retry",
        "internal-reservation-call-place",
        intent === "book" ? { reservation_id: id } : { reservation_id: id, intent },
      );
      if (res.ok) woken++;
      else failed.push({ id, intent, error: res.error });
    }
    return woken;
  };

  // Each wake list reads the kind's due calls (reservation_calls_due_idx),
  // soonest first, then keeps the tickets in the right state. The engine
  // refuses to dial at or after reserved_at (MESITA-4145); the floor only
  // skips tickets the expiry pass already buried.
  let bookIds: string[];
  try {
    bookIds = await dueTickets(
      "attempt",
      callsOfKind(admin, "attempt").eq("status", "scheduled"),
      (q) => q.eq("status", "pending").gte("reserved_at", expiryFloor),
    );
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
  const bookings = { due: bookIds.length, woken: 0 };
  bookings.woken = await wake(bookIds, "book");

  // A not-booked guest call (MESITA-4188) rides a declined, unreachable or
  // unresolved ticket; the engine re-checks the guest's choice.
  const cbIds = await dueTickets(
    "callback",
    callsOfKind(admin, "callback").eq("status", "scheduled"),
    (q) => q.in("status", ["pending", "confirmed", ...NOT_BOOKED_STATES]).gte("reserved_at", expiryFloor),
  );
  const callbacks = { due: cbIds.length, woken: 0 };
  callbacks.woken = await wake(cbIds, "callback_retry");

  // Notices ride on their own columns, not on one state: 'cancelled' is the
  // normal owner, and a failed modification owes a release from 'unreachable'
  // / 'unresolved'; change_declined and offer_taken (MESITA-5918) ride a
  // confirmed table. The engine's gate decides which are still owed.
  const ntIds = (await dueIds(
    callsOfKind(admin, "notice")
      .in("subkind", [...NOTICE_KINDS])
      .or(`status.eq.pending,and(status.eq.scheduled,next_at.lte.${nowIso})`)
      .order("next_at", { ascending: true, nullsFirst: true })
      .limit(limit),
  ));
  const notices = { due: ntIds.length, woken: 0 };
  notices.woken = await wake(ntIds, "cancel_notice");

  const reminderOn = cfg.reminder.enabled;
  const reminders = { due: 0, woken: 0, skipped_knob: !reminderOn };
  if (reminderOn) {
    const rmIds = await dueTickets(
      "reminder",
      callsOfKind(admin, "reminder").eq("status", "scheduled"),
      (q) => q.eq("status", "confirmed").gte("reserved_at", expiryFloor),
    );
    reminders.due = rmIds.length;
    reminders.woken = await wake(rmIds, "reminder");
  }

  return json({
    ok: true,
    offers_released: offersReleased,
    changes_expired: (changeRows ?? []).length + (changeClosedRows ?? []).length,
    expired: expRows.length,
    expired_unconfirmed: (unconfirmedRows ?? []).length,
    expired_out_of_time: (outOfTimeRows ?? []).length,
    expired_guest_calls: guestCalls.scheduled,
    moot_notices: (mootRows ?? []).length,
    moot_reminders: (mootReminderRows ?? []).length,
    reaped,
    owed,
    claims_released: (releasedRows ?? []).length,
    bookings,
    callbacks,
    notices,
    reminders,
    failed,
  });
}
