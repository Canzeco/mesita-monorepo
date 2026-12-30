// THE FREE TEST ADD (MESITA-8121, Pato 2026-12-28: "Add for the moment test
// add button below black to add a place for free"): the guest web's Add a
// place with no payment, through consumer-place-create-anonymous-start with
// `free_test: true`. TEMPORARY: the flag `free_test_add` turns it off, it ends
// by itself at FREE_TEST_ENDS, and a later issue deletes this file.
//
// The page is public and every new place spends Google and AI money, so the
// server holds the gates, in this order:
//   the flag and the end date   → 404 not_available
//   Creation's add switch       → create_off
//   a place Mesita holds        → opens, no slot
//   a payment being turned into this place → payment_running
//   one of the address's tests this hour   → slow_down
//   one of the day's tests, everyone's     → 429 test_limit
// A gate that cannot be read refuses: nothing is created that was not counted.
// `free_test_check: true` only looks the place up, for the box's wait while it
// builds; it never creates, whatever the flag says.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { json } from "../core/http.ts";
import { type LimitKey, limitGiveBack, limitHashKey, limitSubjectHash } from "../core/limits.ts";
import type { OpenRequest } from "../core/request.ts";
import { loadEnrichmentConfigStrict } from "../enrich/enrichment-config.ts";
import { type CreatePlaceOutcome, createMinimalPlace, existingFromDuplicate } from "./create-place.ts";
import { findPlaceByGooglePlaceId } from "./google-ids.ts";
import { parseGooglePlaceId } from "./place-id.ts";
import { clientIp, heldPlaceAnswer, ipKeyOf, type StartAnswer } from "./place-create-start.ts";
import { supabasePlaceCreateDb } from "./place-create-store.ts";

const CALLER = "free-test-add";
const LIMIT: LimitKey = "free_test_adds_per_day";

/** The test ends by itself: two weeks from the day it was asked for. */
export const FREE_TEST_ENDS = "2027-01-12T06:00:00Z";

/** May the box offer the free test now? */
export async function freeTestOpen(admin: SupabaseClient, nowMs = Date.now()): Promise<boolean> {
  return nowMs < Date.parse(FREE_TEST_ENDS) && await flagOn(admin, "free_test_add");
}

type Held = { id: string; slug: string; state?: string };

export type FreeTestDeps = {
  open: () => Promise<boolean>;
  addsOn: () => Promise<boolean>;
  find: () => Promise<Held | null>;
  /** A payment for this place is taken and its place is being made. */
  paymentRunning: () => Promise<boolean>;
  takeAddress: () => Promise<boolean>;
  /** One of the day's slots: true only when one was counted. */
  takeDay: () => Promise<boolean>;
  giveDayBack: () => Promise<unknown>;
  create: () => Promise<CreatePlaceOutcome>;
};

const refuse = (status: number, code: string, en: string, es: string): StartAnswer => ({
  status,
  body: { ok: false, code, error: en, message: { en, es } },
});

const failed = (status: number) =>
  refuse(status, "add_failed", "Couldn't add this place. Try again.", "No se pudo agregar este lugar. Intenta de nuevo.");

function notAdded(outcome: Extract<CreatePlaceOutcome, { ok: false }>): StartAnswer {
  if (outcome.body.code === "place_not_listed") {
    return refuse(409, "place_not_listed", "This place isn't available on Mesita right now.", "Este lugar no está disponible en Mesita por ahora.");
  }
  if (outcome.body.code === "place_permanently_closed") {
    return refuse(422, "place_permanently_closed", "Google says this place closed for good.", "Google dice que este lugar cerró para siempre.");
  }
  if (outcome.status === 422) {
    return refuse(422, "not_addable", "This kind of place isn't on Mesita.", "Este tipo de lugar no está en Mesita.");
  }
  return failed(outcome.status);
}

/** The gates and the create. */
export async function freeTestAdd(deps: FreeTestDeps): Promise<StartAnswer> {
  if (!(await deps.open())) {
    return refuse(404, "not_available", "The free test is off.", "La prueba gratis está apagada.");
  }
  if (!(await deps.addsOn())) {
    return refuse(200, "create_off", "Adding places to Mesita is off right now.", "Agregar lugares a Mesita está apagado por ahora.");
  }
  const held = await deps.find();
  if (held) return heldPlaceAnswer(held);
  if (await deps.paymentRunning()) {
    return refuse(409, "payment_running", "Someone just paid to add this place. Try again in a minute.", "Alguien acaba de pagar por agregar este lugar. Intenta en un minuto.");
  }
  if (!(await deps.takeAddress())) {
    return refuse(429, "slow_down", "Too many tries. Try again in an hour.", "Demasiados intentos. Intenta en una hora.");
  }
  if (!(await deps.takeDay())) {
    return refuse(429, "test_limit", "Today's free tests are used up. Try again tomorrow.", "Las pruebas gratis de hoy se acabaron. Intenta mañana.");
  }

  const outcome = await deps.create();
  if (outcome.ok) {
    const { id, slug, state } = outcome.place;
    return heldPlaceAnswer({ id, slug, state });
  }
  // A refusal under 500 comes before the place is saved: the slot goes back.
  // After a 5xx the place may exist, so the slot stays spent.
  if (outcome.status < 500) await deps.giveDayBack();
  const raced = existingFromDuplicate(outcome);
  return raced ? heldPlaceAnswer(raced) : notAdded(outcome);
}

/** The door's branch: `free_test_check` looks, `free_test` adds. */
export async function answerFreeTest(ctx: OpenRequest & { req: Request }, body: Record<string, unknown>): Promise<Response> {
  const { admin, env, req } = ctx;
  const googlePlaceId = parseGooglePlaceId(body.google_place_id);
  if (!googlePlaceId) return json({ ok: false, code: "invalid", error: "google_place_id is required" }, 400);
  const find = () => findPlaceByGooglePlaceId(admin, googlePlaceId);

  if (body.free_test_check === true) {
    const held = await find();
    if (!held) return json({ ok: true, exists: false });
    const answer = heldPlaceAnswer(held);
    return json(answer.body, answer.status);
  }

  const address = clientIp(req.headers);
  if (address === "unknown") return json({ ok: false, code: "address_unknown", error: "Couldn't add this place. Try again." }, 400);
  const config = await loadEnrichmentConfigStrict(admin);
  const ref = crypto.randomUUID();
  // One count for everyone together, as sign_in_codes_per_day counts.
  const everyone = await limitSubjectHash(limitHashKey(), "all");

  const answer = await freeTestAdd({
    open: () => freeTestOpen(admin),
    addsOn: () => Promise.resolve(config.enrichCreateOnOpenConsumer),
    find,
    paymentRunning: async () => {
      const { data, error } = await admin.from("place_creation_payments").select("id")
        .eq("google_place_id", googlePlaceId).in("status", ["paid", "creating"]).limit(1);
      if (error) throw new Error(`free_test_payment: ${error.message}`);
      return (data ?? []).length > 0;
    },
    // Its own hourly count, so a test never spends a paid start's slot.
    takeAddress: async () =>
      await supabasePlaceCreateDb(admin).ipTake(await ipKeyOf(env.serviceKey, `free-test:${address}`), config.enrichConsumerCreateStartsPerIpHour),
    // Read raw: limitTake calls a missing or switched-off limit "allowed", and
    // here an uncounted add must not go through.
    takeDay: async () => {
      const { data, error } = await admin.rpc("limit_take", { p_key: LIMIT, p_subject: everyone, p_ref: ref });
      if (error) throw new Error(`free_test_day: ${error.message}`);
      const take = data as { ok?: unknown; code?: unknown } | null;
      return take?.ok === true && take.code === "ok";
    },
    giveDayBack: () => limitGiveBack(admin, LIMIT, everyone, ref),
    create: () => createMinimalPlace({ admin, callerName: CALLER, googlePlaceId }),
  });
  console.log(`[${CALLER}]`, JSON.stringify({ google_place_id: googlePlaceId, status: answer.status, code: answer.body.code ?? "ok" }));
  return json(answer.body, answer.status);
}
