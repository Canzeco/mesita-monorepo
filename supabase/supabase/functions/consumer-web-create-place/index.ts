// Supabase Edge Function — consumer-web-create-place (LIVE consumer create path)
//
// The signed-in consumer opens a Google-only result's full profile and
// passes its `googlePlaceId`. This is GET-OR-CREATE (MESITA-2298): a
// google_place_id Mesita already holds answers 200 with that row and
// `created: false`, before the quota and before any Google spend; a new one
// runs the shared core and answers 201 with `created: true`:
//   1. authenticate the consumer; an anonymous session is refused 401
//      `sign_in` before anything (MESITA-4681: anonymous visitors never add
//      a place),
//   2. look the id up; an existing row opens at once,
//   2b. Configurations › Creation › "Create the profile on open · consumer
//       app" must be on, else 403 `create_on_open_off` (no quota, no Google),
//   2c. the guest's month (MESITA-4681): at most Creation's places per
//       month, else 429 `monthly_limit`; after Google's Details the minimum
//       Google reviews and the Atlas category are checked by the same
//       verdict the Generate preview shows (_shared/places/consumer-create-verdict.ts),
//   2b'. MESITA-5180: while Creation charges (`enrichConsumerCreatePaid`), a
//       NEW place answers 402 `payment_required` with the price; the paid
//       create runs only from a paid place_creation_payments row
//       (_shared/places/place-create-payment.ts). The monthly cap and the 24 h
//       quota below count free creates only: paid adds write neither ledger.
//   3. createMinimalPlace (_shared/places/create-place.ts): dedupe → Google spine →
//      save ready + enriched_at null. Does NOT seed Enricher. Guests vote
//      on the Enrich tab; the Crenup threshold queues Enricher 1–8.
//   A create that loses the unique-index race answers like step 2.
// Nothing here runs on a render, a prefetch or a pin tap: the client calls
// it only from the explicit open. Every open, whatever its outcome, leaves
// one place_open_events row (MESITA-2323), written after the outcome and
// never blocking the answer.
//
// Local:  supabase functions serve consumer-web-create-place
// Deploy: supabase functions deploy consumer-web-create-place

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  json,
  readJson,
  serveJson,
} from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { runInBackground } from "../_shared/core/background.ts";
import {
  createMinimalPlace,
  existingFromDuplicate,
  findPlaceByGooglePlaceId,
  openedExistingPlace,
} from "../_shared/places/create-place.ts";
import { consumeConsumerCreateQuota } from "../_shared/places/create-quota.ts";
import {
  type PlaceOpenRecord,
  recordPlaceOpen,
} from "../_shared/places/place-open-events.ts";
import { normalizeEnrichmentConfig } from "../_shared/enrich/enrichment-config.ts";
import { readAppConfig } from "../_shared/admin/write-config.ts";
import { addVerdict, placesAddedThisMonth } from "../_shared/places/consumer-create-verdict.ts";
import { paymentRequired } from "../_shared/places/place-create-payment.ts";

type Body = { googlePlaceId?: string };

serveJson("consumer-web-create-place", async (req) => {
  // Authenticate the consumer.
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  // Anonymous visitors never add a place (MESITA-4681), not even one Mesita holds:
  // the app sends them to sign in.
  if (user.raw?.is_anonymous === true) {
    return json({ ok: false, code: "sign_in", error: "Sign in to add places to Mesita." }, 401);
  }

  // Parse input.
  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const googlePlaceId = (bodyRes.body.googlePlaceId ?? "").toString().trim();
  if (!googlePlaceId) {
    return json({ ok: false, error: "googlePlaceId is required" }, 400);
  }

  const log = (rec: Omit<PlaceOpenRecord, "googlePlaceId" | "consumerId" | "caller">) =>
    recordPlaceOpen(admin, {
      googlePlaceId,
      consumerId: user.id,
      caller: "consumer-web-create-place",
      ...rec,
    });
  const placeIdOf = (row: unknown): string | null => {
    const id = (row as { id?: unknown } | null)?.id;
    return typeof id === "string" ? id : null;
  };

  // Get: a place Mesita holds opens without spending quota or Google money.
  const existing = await findPlaceByGooglePlaceId(admin, googlePlaceId);
  if (existing) {
    // The guest is waiting on this open; the audit line is written after
    // the answer leaves (MESITA-3029).
    runInBackground(log({ outcome: "existing", placeId: placeIdOf(existing) }));
    return json(openedExistingPlace(existing), 200);
  }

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
  // place is added only through consumer-web-start-place-create's Checkout;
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
    user.id,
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
    return json({ ok: false, code: month.code, error: month.message }, 429);
  }

  // Per-consumer rolling 24 h quota — every CREATE attempt is metered BEFORE
  // any Google spend (create-quota.ts has the abuse rationale).
  const quota = await consumeConsumerCreateQuota(
    admin,
    user.id,
    googlePlaceId,
    "consumer-web-create-place",
    creationConfig.enrichConsumerCreatesPerDay,
    { ownCallerOnly: true },
  );
  if (!quota.ok) {
    await log({ outcome: "refused", code: "quota" });
    return quota.response;
  }

  const created = await createMinimalPlace({
    admin,
    callerName: "consumer-web-create-place",
    googlePlaceId,
    minGoogleReviews: creationConfig.enrichConsumerMinGoogleReviews,
  });
  if (!created.ok) {
    // Lost the unique-index race to a concurrent open: that row is the answer.
    const raced = existingFromDuplicate(created);
    if (raced) {
      await log({ outcome: "existing", placeId: placeIdOf(raced), code: "raced" });
      return json(openedExistingPlace(raced), 200);
    }
    await log({ outcome: "failed", code: `status_${created.status}` });
    return json(created.body, created.status);
  }

  await log({ outcome: "created", placeId: placeIdOf(created.place) });

  return json(
    {
      ok: true,
      created: true,
      place: created.place,
      enrichment: created.enrichment,
    },
    201,
  );
});
