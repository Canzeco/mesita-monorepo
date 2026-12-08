// The admin and consumer gates and audit around handleCreatePlace, for
// admin-place-create and consumer-place-create (MESITA-5448).
// Business's gate is _shared/business/create-place-gate.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { normalizeEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { readAppConfig } from "../admin/write-config.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";
import { consumeDailyAddSlot, giveBackDailyAddSlot, giveBackMonthlySlot, takeMonthlyAddSlot } from "./create-quota.ts";
import { addVerdict, placesAddedThisMonth } from "./consumer-create-verdict.ts";
import { paymentRequired } from "./place-create-payment.ts";
import type { CreatedOk, OpenLog } from "./create-place-handler.ts";
import type { CreatePlaceOutcome } from "./create-place.ts";

// ── admin-place-create ──────────────────────────────────────────────

/** `onOpen: true` (a Google-only row's name on Single Place › Find) is gated by
 *  Configurations › Creation › "Create the profile on open · admin app". */
export async function adminCreateOnOpenGate(
  admin: SupabaseClient,
  actorUserId: string,
  placeId: string,
  onOpen: boolean,
): Promise<Response | null> {
  if (onOpen) {
    const creation = await readAppConfig(
      admin,
      "enrichment_config",
      "enrichment_config_read",
    );
    if (!creation.ok) return creation.response;
    const createOnOpen = normalizeEnrichmentConfig(
      creation.row?.enrichment_config,
    ).enrichCreateOnOpenAdmin;
    if (!createOnOpen) {
      await recordAdminOperatorEvent(admin, {
        verb: "create",
        outcome: "failed",
        actorUserId,
        source: "admin-place-create",
        detail: { code: "create_on_open_off", googlePlaceId: placeId },
      });
      return json(
        {
          ok: false,
          code: "create_on_open_off",
          error: "Create on open is off for the admin app (Configurations › Creation).",
        },
        403,
      );
    }
  }
  return null;
}

/** The operator event for a failed admin create. */
export function adminCreateFailed(admin: SupabaseClient, actorUserId: string, placeId: string) {
  return async (created: Extract<CreatePlaceOutcome, { ok: false }>) => {
    await recordAdminOperatorEvent(admin, {
      verb: "create",
      outcome: "failed",
      actorUserId,
      source: "admin-place-create",
      detail: {
        code: (created.body as { code?: string }).code ?? "create_failed",
        googlePlaceId: placeId,
      },
    });
  };
}

/** The operator event for a created admin place, then the 201. */
export function adminCreateReply(admin: SupabaseClient, actorUserId: string, placeId: string) {
  return async (created: CreatedOk) => {
    await recordAdminOperatorEvent(admin, {
      verb: "create",
      outcome: "succeeded",
      placeId: created.place.id,
      actorUserId,
      source: "admin-place-create",
      detail: { googlePlaceId: placeId },
    });

    return json(
      { ok: true, place: created.place, enrichment: created.enrichment },
      201,
    );
  };
}

// ── consumer-place-create ───────────────────────────────────────────

/** The consumer app's gates after the lookup, in order: Create on open,
 *  payment, the guest's month, the daily add limit. Returns the minimum Google
 *  reviews createMinimalPlace checks, and the add's two slots: the daily one
 *  and the guest's month one (MESITA-5896, MESITA-6182: both given back by
 *  consumerVerdictRefused when the add did not happen). */
export type ConsumerGateState = { minGoogleReviews: number; addSlotRef: string; monthSlotId: number };

export async function consumerCreateGate(
  admin: SupabaseClient,
  userId: string,
  log: OpenLog,
  googlePlaceId: string,
): Promise<Response | ConsumerGateState> {
  // The operator's switch, read before any spend: off means a Google-only
  // result stays Google's when a guest opens it.
  const creation = await readAppConfig(
    admin,
    "enrichment_config",
    "enrichment_config_read",
  );
  if (!creation.ok) return creation.response;
  const creationConfig = normalizeEnrichmentConfig(
    creation.row?.enrichment_config,
  );
  const createOnOpen = creationConfig.enrichCreateOnOpenConsumer;
  if (!createOnOpen) {
    await log({ outcome: "refused", code: "create_on_open_off" });
    return json(
      {
        ok: false,
        code: "create_on_open_off",
        error: "This place isn't on Mesita yet.",
      },
      403,
    );
  }

  // Adding a place costs money (MESITA-5180): while Creation charges, a NEW
  // place is added only through consumer-place-create-start's Checkout;
  // existing places opened free above. Nothing is spent or metered here.
  const pay = paymentRequired({
    paid: creationConfig.enrichConsumerCreatePaid,
    priceCents: creationConfig.enrichConsumerCreatePriceCents,
  });
  if (pay) {
    await log({ outcome: "refused", code: "payment_required" });
    return json(pay.body, pay.status);
  }

  // The guest's month, before any spend. The place's own gates (reviews,
  // category) need Google's Details, so createMinimalPlace answers them below.
  const used = await placesAddedThisMonth(
    admin,
    userId,
    creationConfig.enrichConsumerCreatesPerMonth,
  );
  const month = addVerdict({
    signedIn: true,
    reviewCount: null,
    categoryAllowed: true,
    usedThisMonth: used,
    config: { ...creationConfig, enrichConsumerMinGoogleReviews: 0 },
  });
  if (!month.canAdd) {
    await log({ outcome: "refused", code: month.code ?? "refused" });
    return json({ ok: false, code: month.code, error: month.message, values: month.values }, 429);
  }

  // The account's daily add limit (places_added_per_account_day, shared with
  // the Business door; a paid add takes none, MESITA-6299), taken BEFORE any Google spend.
  const slot = await consumeDailyAddSlot(admin, userId);
  if (!slot.ok) {
    if (slot.refused) await log({ outcome: "refused", code: "quota" });
    else await log({ outcome: "failed", code: "quota_unavailable" });
    return slot.response;
  }

  // The guest's month slot, reserved before any Google spend (MESITA-6182):
  // the read above only answers early; this is the count that parallel adds
  // cannot pass together.
  const monthSlot = await takeMonthlyAddSlot(admin, userId, googlePlaceId, creationConfig.enrichConsumerCreatesPerMonth);
  if (!monthSlot.ok) {
    await giveBackDailyAddSlot(admin, userId, slot.ref);
    if (monthSlot.limited) {
      await log({ outcome: "refused", code: "monthly_limit" });
      return json({
        ok: false,
        code: "monthly_limit",
        error: `You've added your ${creationConfig.enrichConsumerCreatesPerMonth} places this month. More next month.`,
        values: { limit: creationConfig.enrichConsumerCreatesPerMonth },
      }, 429);
    }
    await log({ outcome: "failed", code: "month_slot_unavailable" });
    return json({ ok: false, error: monthSlot.error }, 500);
  }
  return {
    minGoogleReviews: creationConfig.enrichConsumerMinGoogleReviews,
    addSlotRef: slot.ref,
    monthSlotId: monthSlot.id,
  };
}

/** MESITA-5896: an add that did not happen (the verdict refused the place:
 *  too few reviews, a category not on Mesita; a failure; a lost race) is not
 *  an add: its daily slot and its month slot go back, so such tries never lock
 *  the guest out. */
export function consumerVerdictRefused(admin: SupabaseClient, userId: string) {
  return async (state: { addSlotRef: string; monthSlotId?: number }) => {
    await giveBackDailyAddSlot(admin, userId, state.addSlotRef);
    if (state.monthSlotId !== undefined) await giveBackMonthlySlot(admin, state.monthSlotId);
  };
}

/** The consumer app's 201. */
export function consumerCreateReply(created: CreatedOk): Promise<Response> {
  return Promise.resolve(json(
    {
      ok: true,
      created: true,
      place: created.place,
      enrichment: created.enrichment,
    },
    201,
  ));
}
