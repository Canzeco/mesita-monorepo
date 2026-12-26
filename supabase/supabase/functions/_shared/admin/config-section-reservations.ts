// _shared/admin/config-section-reservations.ts — the `reservations` section.
//
// Was admin-web-get-reservations-config / admin-web-update-reservations-config
// (MESITA-1724 collapse). The Reservationist knobs on
// app_config.reservations_config: whether an operator's hand-picked channel
// survives a re-enrich, test mode, the abuse limits and the cap escape hatch. The channel itself is phone, fixed in code (MESITA-842);
// the priority / disabled knobs that ranked it are retired (MESITA-2144). See
// 20260715120000_reservations_config.sql +
// 20260805105000_reservations_phone_only.
//
// READ owns a handler because the page is fed by TWO queries — the policy, and
// the needs-attention feed below. WRITE owns one because its normalizer
// REFUSES rather than coerces (an enabled test-call override with no plausible
// number must 400, never quietly clamp into ringing the wrong phone), the
// saved row is echoed raw rather than re-normalized, and the save must carry
// the `expectedUpdatedAt` the page loaded: none or a stale one is 409 and
// nothing is written (MESITA-5979).
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import { readAppConfig, requireExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";
import {
  appConfigMissing,
  type ConfigSection,
  type SectionWriteContext,
} from "./config-section-base.ts";
import { normalizeConfig } from "../reservations/reservations-config-normalize.ts";
import { readTicketsAmong } from "../reservations/reservation-doc.ts";
import { failedCalls, withAttentionNotes } from "../reservations/reservation-legs-read.ts";
import { BOOKING_HORIZON_MONTHS, MAX_PARTY_SIZE } from "../reservations/reservation-bounds.ts";
import { LAST_TABLE_MINUTES, NO_RESERVATIONS_BEFORE_MINUTE } from "../reservations/reservation-hours.ts";

/** The most reservations Issues › Needs attention lists; the answer carries it
 *  as `needs_attention_cap` so the console prints it (MESITA-6015). */
const NEEDS_ATTENTION_CAP = 30;

export async function readReservationsSection(
  admin: SupabaseClient,
  section: ConfigSection,
): Promise<Response> {
  const res = await readAppConfig(
    admin,
    `${section.column}, updated_at`,
    section.readError ?? `${section.column}_read`,
  );
  if (!res.ok) return res.response;
  if (!res.row) return appConfigMissing();

  // ── Needs attention (eng-review 2026-08-04) ────────────────────────────────
  // The protocol exists because states nobody reads stop silently — this feed
  // is the reader. Every terminal-bad state a human must act on:
  //   · notice_state=failed      notice never delivered (a held table)
  //   · attempts_state=error     booking run died — older tickets only: since
  //                              MESITA-3619 every booking dead end ends the
  //                              ticket and tells the guest
  // Newest failure first (updated_at), not table time. A failed read is
  // named; a list longer than 30 says so (MESITA-4142): failures are never
  // cleared, so the cap would otherwise hide the oldest with no hint.
  // The failures live on reservation_calls (MESITA-5451); the list is their
  // tickets, flat. Each shows the note of the call it is listed
  // for, not the booking note (MESITA-5851).
  let attention: unknown[] = [];
  let attentionErr: { message: string } | null = null;
  let count = 0;
  try {
    const failed = await failedCalls(admin);
    const ids = [...new Set(failed.map((c) => c.reservation_id))];
    count = ids.length;
    attention = withAttentionNotes(
      await readTicketsAmong<{ id: string; last_call_state: string | null }>(
        admin,
        ids,
        "id, reference_code, state, reserved_at, last_call_state, notice_state, notice_kind, attempts_state, consumer_confirmed_at, is_test",
        (q) => q.order("updated_at", { ascending: false }).limit(NEEDS_ATTENTION_CAP),
      ),
      failed,
    );
  } catch (e) {
    attentionErr = { message: errorMessage(e) };
  }

  return jsonOk({
    config: res.row[section.column],
    updatedAt: res.row.updated_at,
    needs_attention: attentionErr ? [] : (attention ?? []),
    needs_attention_error: attentionErr?.message ?? null,
    needs_attention_more: !attentionErr && (count ?? 0) > NEEDS_ATTENTION_CAP,
    needs_attention_cap: NEEDS_ATTENTION_CAP,
    // The rules the code holds and no setting changes (MESITA-7327): the
    // constants themselves, so the page never keeps a copy.
    rules: {
      max_party_size: MAX_PARTY_SIZE,
      horizon_months: BOOKING_HORIZON_MONTHS,
      no_reservations_before_minute: NO_RESERVATIONS_BEFORE_MINUTE,
      last_table_minutes: LAST_TABLE_MINUTES,
    },
  });
}

export async function writeReservationsSection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = requireExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  const norm = normalizeConfig(ctx.body.config);
  if (!norm.ok) return jsonError(norm.error, 400);

  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: norm.value, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp },
  );
  if (!saved.ok) return saved.response;

  return jsonOk({
    config: saved.row[section.column],
    updatedAt: saved.row.updated_at,
  });
}
