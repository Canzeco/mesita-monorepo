// The admin and consumer gates and audit around handleCreatePlace, for
// admin-place-create and consumer-place-create (MESITA-5448).
// Business's gate is _shared/business/create-place-gate.ts.

import { readPlatformPrices } from "../pricing/platform-prices.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { normalizeEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { readAppConfig } from "../admin/write-config.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";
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
 *  payment. Returns the minimum Google reviews createMinimalPlace checks. No
 *  count of adds, by day or by month: Pato retired both (MESITA-6309,
 *  MESITA-6315). */
export type ConsumerGateState = { minGoogleReviews: number };

export async function consumerCreateGate(
  admin: SupabaseClient,
  log: OpenLog,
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
    // MESITA-6354: Admin › Pricing's price for every other country; the paid
    // card reads the place's own (consumer-place-create-get).
    priceCents: (await readPlatformPrices(admin)).prices.place_create_cents.default,
  });
  if (pay) {
    await log({ outcome: "refused", code: "payment_required" });
    return json(pay.body, pay.status);
  }

  return {
    minGoogleReviews: creationConfig.enrichConsumerMinGoogleReviews,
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
