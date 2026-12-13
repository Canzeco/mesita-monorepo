// Supabase Edge Function — service-phone-pair
//
// MESITA-6780: a waiter phone opens the pairing link the owner showed in
// Business (service.mesita.ai/pair/<token>) and keeps the key this answers.
// service-sign-in then gives this phone a scan token for the place's guests.
// One pairing link pairs one phone once (409 already_used).
//
// Body: { pair_token, label? }
// Response: { ok: true, place: { id, name }, phone_key }
//   400 · 404 pair_gone (expired or not Mesita's) · 409 already_used | too_many

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { scanTokenSecret } from "../_shared/bills/scan-token.ts";
import { checkPairToken, hashPhoneKey, listWaiterPhones, mintPhoneKey, readPhoneLabel, WAITER_PHONES_MAX } from "../_shared/bills/waiter-phones.ts";

serveJson("service-phone-pair", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const pair = await checkPairToken(scanTokenSecret(env.serviceKey), bodyRes.body.pair_token, Date.now());
  if (!pair) return json({ ok: false, code: "pair_gone", error: "This pairing link expired. Ask the owner for a new one." }, 404);
  try {
    const placeRes = await readVoucherPlace(admin, pair.placeId);
    if (!placeRes.ok) throw new Error(placeRes.error);
    if (!placeRes.place) return json({ ok: false, code: "pair_gone", error: "This place is gone." }, 404);
    if ((await listWaiterPhones(admin, pair.placeId)).length >= WAITER_PHONES_MAX) {
      return json({ ok: false, code: "too_many", error: "This place has paired all the phones it can. Ask the owner to remove one." }, 409);
    }
    const key = mintPhoneKey();
    const ins = await admin.from("place_waiter_phones").insert({
      place_id: pair.placeId,
      key_hash: await hashPhoneKey(key),
      pair_jti: pair.jti,
      label: readPhoneLabel(bodyRes.body.label),
    });
    if (ins.error) {
      if (ins.error.code === "23505") return json({ ok: false, code: "already_used", error: "This pairing link was already used. Ask the owner for a new one." }, 409);
      throw new Error(ins.error.message);
    }
    console.log("[service-phone-pair]", JSON.stringify({ outcome: "paired", place_id: pair.placeId }));
    return json({ ok: true, place: { id: pair.placeId, name: placeRes.place.name ?? null }, phone_key: key });
  } catch (err) {
    return failWithRequestId("service-phone-pair", "Couldn't pair this phone. Try again.", err);
  }
});
