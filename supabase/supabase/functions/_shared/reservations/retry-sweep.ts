// supabase-cron-retry-reservations · the sweep (MESITA-5448): every step the
// cron runs, in its load-bearing order (see the function's header), then the
// wakes that hand due errands back to supabase-edgefunc-place-reservation-call.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { EFEnv } from "../core/auth.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { loadReservationsConfig } from "./reservations-config.ts";
import {
  closeUnansweredChanges,
  expireStalePending,
  expireUnansweredChanges,
  reapUnplacedClaims,
  type ReservationPatch,
  skipMootNotices,
  skipMootReminders,
  validateReservationPatch,
  writeReservation,
} from "./reservation-doc.ts";
import { deadEndPatch, deadEndOutcome } from "./reservation-dead-end.ts";
import {
  OPEN_OFFER_MATCH,
  type OfferTicket,
  releaseUnansweredOffer,
} from "./reservation-negotiation.ts";
import { placeZone } from "../core/local-time.ts";
import { keepOriginalPatch } from "./reservation-change.ts";

import { fetchConversation, resolveElevenLabsKey } from "../integrations/elevenlabs/elevenlabs.ts";
import {
  applyCallResult,
  AWAITING,
  type CallResult,
  GIVE_UP,
  type OutcomeTicket,
  OUTCOME_TICKET_COLUMNS,
  owedCallStep,
  readConversation,
  NOT_BOOKED_STATES,
  REAP_UNPLACED,
  STALE_CLAIM_MS,
  supabaseOutcomeStore,
} from "./reservation-call-outcome.ts";

/** Throws if the patch fails validateReservationPatch — every bulk sweep
 * below hardcodes its own patch, so a validation failure here means the
 * literal patch itself is wrong, not bad caller input; fail loud. */
function validated(patch: Record<string, unknown>): Record<string, unknown> {
  const res = validateReservationPatch(patch);
  if (!res.ok) throw new Error(`reservation-retries: invalid patch — ${res.error}`);
  return res.patch;
}

const EXPIRE_AFTER_MS = 4 * 3600_000; // mirrors the app's passed-grace window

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

  const store = supabaseOutcomeStore(admin, env, "supabase-cron-retry-reservations");

  // ── 0 · Offers nobody took: release the place, end the ticket ─────────────
  // Few rows (open counter-offers only); each deadline needs the place's zone.
  const { data: offerRows } = await admin
    .from("reservation_tickets")
    .select("id, consumer_id, reference_code, reserved_at, place_id, state, attempts_state, reported_verdict, alternatives")
    .match(OPEN_OFFER_MATCH)
    .order("reserved_at", { ascending: true })
    .limit(limit);
  let offersReleased = 0;
  for (const row of (offerRows ?? []) as Array<OfferTicket & OutcomeTicket>) {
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
      );
      if (released) offersReleased++;
    } catch (e) {
      failed.push({ id: row.id, intent: "offer_release", error: e instanceof Error ? e.message : String(e) });
    }
  }

  // ── 0b · Changes nobody answered: keep the table, tell the place ──────────
  // A confirmed table with no notice owed gets the change_declined notice;
  // any other open proposal past its deadline just closes.
  const { data: changeRows } = await expireUnansweredChanges(
    admin,
    validated(keepOriginalPatch("expired", "none", new Date(nowIso))),
    nowIso,
  );
  const { data: changeClosedRows } = await closeUnansweredChanges(
    admin,
    validated(keepOriginalPatch("expired", "running", new Date(nowIso))),
    nowIso,
  );

  // ── 1 · Expiry: bury stuck pending tickets FIRST ───────────────────────────
  const { data: expRows } = await expireStalePending(
    admin,
    validated(deadEndPatch(
      "expired",
      "expired: the reserved time passed while still unconfirmed",
    )),
    expiryFloor,
  );
  // A dead end tells the guest (_shared/reservations/reservation-dead-end.ts).
  const expired = (expRows ?? []) as Array<
    { id: string; consumer_id: string; reference_code: string | null; place_id: string | null }
  >;
  for (const t of expired) {
    // A failed place read only costs the row its name and photo.
    const place = t.place_id ? await store.place(t.place_id).catch(() => null) : null;
    await store.notify(t as unknown as OutcomeTicket, place, deadEndOutcome("expired"));
  }

  // ── 2 · Moot notices: nobody needs a release call about a passed slot ──────
  const { data: mootRows } = await skipMootNotices(
    admin,
    validated({
      notice_state: "skipped",
      notice_next_at: null,
      last_call_state: "cancel notice skipped — the slot already passed",
    }),
    expiryFloor,
  );

  const { data: mootReminderRows } = await skipMootReminders(
    admin,
    validated({
      reminder_state: "skipped",
      reminder_at: null,
      last_call_state: "reminder skipped — the slot already passed",
    }),
    expiryFloor,
  );

  // ── 3 · Reaper: zombie claims self-heal here ───────────────────────────────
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

  // ── 3b · Owed outcomes: a placed call is read once, never redialed ───────
  const owed = { due: 0, applied: 0, waiting: 0 };
  const elevenKey = await resolveElevenLabsKey();
  for (const leg of Object.keys(AWAITING) as Array<keyof typeof AWAITING>) {
    const a = AWAITING[leg];
    const { data: rows } = await admin
      .from("reservation_tickets")
      .select(OUTCOME_TICKET_COLUMNS)
      .eq(a.field, a.state)
      .not(a.conv, "is", null)
      .not("claimed_at", "is", null)
      .lt("claimed_at", staleClaim)
      .order("claimed_at", { ascending: true })
      .limit(limit);
    for (const row of (rows ?? []) as unknown as OutcomeTicket[]) {
      owed.due++;
      const conv = String((row as unknown as Record<string, unknown>)[a.conv]);
      let result: CallResult | null = null;
      if (elevenKey?.startsWith("sk_")) {
        const got = await fetchConversation(elevenKey, conv);
        if (got.ok) result = readConversation(got.body);
        else console.error(`[reservation-retries] read ${conv} failed: ${got.error}`);
      }
      if (!result?.final) {
        if (owedCallStep(row.claimed_at, Date.now()) === "read") {
          owed.waiting++;
          continue;
        }
        result = GIVE_UP;
      }
      try {
        const applied = await applyCallResult(store, conv, result);
        if (applied.applied) owed.applied++;
      } catch (e) {
        failed.push({ id: row.id, intent: `outcome:${leg}`, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }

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
        "supabase-cron-retry-reservations",
        "supabase-edgefunc-place-reservation-call",
        intent === "book" ? { reservation_id: id } : { reservation_id: id, intent },
      );
      if (res.ok) woken++;
      else failed.push({ id, intent, error: res.error });
    }
    return woken;
  };

  const { data: bookRows, error: bookErr } = await admin
    .from("reservation_tickets")
    .select("id")
    .eq("state", "pending")
    .eq("attempts_state", "scheduled")
    .not("next_attempt_at", "is", null)
    .lte("next_attempt_at", nowIso)
    // The engine refuses to dial at or after reserved_at (MESITA-4145). This
    // floor only skips tickets the expiry pass already buried.
    .gte("reserved_at", expiryFloor)
    .order("next_attempt_at", { ascending: true })
    .limit(limit);
  if (bookErr) return json({ ok: false, error: bookErr.message }, 500);
  const bookings = { due: (bookRows ?? []).length, woken: 0 };
  bookings.woken = await wake((bookRows ?? []).map((r) => r.id), "book");

  const { data: cbRows } = await admin
    .from("reservation_tickets")
    .select("id")
    // A not-booked guest call (MESITA-4188) rides a declined, unreachable or
    // unresolved ticket; the engine re-checks the guest's choice.
    .in("state", ["pending", "confirmed", ...NOT_BOOKED_STATES])
    .eq("callback_state", "scheduled")
    .not("callback_next_attempt_at", "is", null)
    .lte("callback_next_attempt_at", nowIso)
    .gte("reserved_at", expiryFloor)
    .order("callback_next_attempt_at", { ascending: true })
    .limit(limit);
  const callbacks = { due: (cbRows ?? []).length, woken: 0 };
  callbacks.woken = await wake((cbRows ?? []).map((r) => r.id), "callback_retry");

  // Notices ride on their own columns, not on one state: 'cancelled' is the
  // normal owner, and a failed modification owes a release from 'unreachable'
  // / 'unresolved'. Live tickets are excluded by the engine's gate.
  const { data: ntRows } = await admin
    .from("reservation_tickets")
    .select("id")
    .in("notice_kind", ["place_cancel", "guest_cancel", "change_declined"])
    .or(`notice_state.eq.pending,and(notice_state.eq.scheduled,notice_next_at.lte.${nowIso})`)
    .limit(limit);
  const notices = { due: (ntRows ?? []).length, woken: 0 };
  notices.woken = await wake((ntRows ?? []).map((r) => r.id), "cancel_notice");

  const reminderOn = (await loadReservationsConfig(admin)).reminder.enabled;
  const reminders = { due: 0, woken: 0, skipped_knob: !reminderOn };
  if (reminderOn) {
    const { data: rmRows } = await admin
      .from("reservation_tickets")
      .select("id")
      .eq("state", "confirmed")
      .eq("reminder_state", "scheduled")
      .not("reminder_at", "is", null)
      .lte("reminder_at", nowIso)
      .gte("reserved_at", expiryFloor)
      .order("reminder_at", { ascending: true })
      .limit(limit);
    reminders.due = (rmRows ?? []).length;
    reminders.woken = await wake((rmRows ?? []).map((r) => r.id), "reminder");
  }

  return json({
    ok: true,
    offers_released: offersReleased,
    changes_expired: (changeRows ?? []).length + (changeClosedRows ?? []).length,
    expired: (expRows ?? []).length,
    moot_notices: (mootRows ?? []).length,
    moot_reminders: (mootReminderRows ?? []).length,
    reaped,
    owed,
    bookings,
    callbacks,
    notices,
    reminders,
    failed,
  });
}
