// Supabase Edge Function — service-sign-in
//
// MESITA-5464: no waiter codes. The waiter scans the guest's live QR (or
// reopens a bill it started) and goes straight to the bill: this answers a
// scan token for that QR's place (_shared/bills/scan-token.ts). The guest's own Pay
// is the check on every bill.
//
// MESITA-6780: only a phone the place's owner paired gets the key. The call
// carries the phone keys this phone keeps (one per place it is paired with);
// none live for the QR's place answers 403 pair_needed, so a guest holding
// only their own QR can never be their own waiter, session or not.
//
// Body: { token | bill_id, phone_keys: string[] }
// Response: { ok: true, place: { id, name }, staff_token }
//   400 bad_request · 403 own_bill (MESITA-6774: the caller's session is the
//   QR's or bill's own guest) | pair_needed (MESITA-6780: this phone is not
//   paired with the place) · 404 code_gone (the QR expired) | gone (the
//   place can't take payments) · 409 place_needed (the QR was opened on no place)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { callTabRpc } from "../_shared/bills/tab.ts";
import { hashPayCode, readSignInBy } from "../_shared/bills/pay-bill-input.ts";
import { ownBillRefusal } from "../_shared/bills/pay-bill-staff.ts";
import { mintScanToken, readScanEpoch, scanTokenSecret } from "../_shared/bills/scan-token.ts";
import { pairedPhone, readPhoneKeys } from "../_shared/bills/waiter-phones.ts";

serveJson("service-sign-in", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const by = readSignInBy(bodyRes.body);
  if (!by) return json({ ok: false, code: "bad_request", error: "Scan the guest's QR again" }, 400);

  try {
    const codeHash = by.kind === "token" ? await hashPayCode(by.token) : null;
    // MESITA-6774: a guest never gets a waiter's key for their own QR or bill.
    const own = await ownBillRefusal(req, env, admin, by.kind === "token" ? { codeHash: codeHash! } : { billId: by.billId });
    if (own) {
      console.log("[service-sign-in]", JSON.stringify({ outcome: "own_bill" }));
      return own;
    }
    const r = await callTabRpc(admin, "pay_code_place", {
      p_token_hash: codeHash,
      p_bill_id: by.kind === "bill" ? by.billId : null,
    });
    if (r.ok !== true) {
      console.log("[service-sign-in]", JSON.stringify({ outcome: r.code }));
      if (r.code === "place_needed") return json({ ok: false, code: "place_needed", error: "Ask the guest to open Pay on your place, then scan again." }, 409);
      if (r.code === "gone") return json({ ok: false, code: "gone", error: "This place can't take payments" }, 404);
      return json({ ok: false, code: "code_gone", error: "That QR expired. Scan the guest's QR again." }, 404);
    }
    const placeId = String(r.place_id);
    const placeRes = await readVoucherPlace(admin, placeId);
    if (!placeRes.ok) throw new Error(placeRes.error);
    if (!placeRes.place) throw new Error("sign_in: place gone");
    // MESITA-6780: the waiter's side proves it is the place's.
    if (!(await pairedPhone(admin, placeId, readPhoneKeys(bodyRes.body.phone_keys), new Date().toISOString()))) {
      console.log("[service-sign-in]", JSON.stringify({ outcome: "pair_needed", place_id: placeId }));
      return json({
        ok: false,
        code: "pair_needed",
        place: { id: placeId, name: placeRes.place.name ?? null },
        error: "This phone isn't paired with this place. Ask the owner to pair it in Mesita Business › General › Waiter phones.",
      }, 403);
    }
    const token = await mintScanToken(scanTokenSecret(env.serviceKey), placeId, await readScanEpoch(admin, placeId), Date.now());
    console.log("[service-sign-in]", JSON.stringify({ outcome: "ok", place_id: placeId }));
    return json({ ok: true, place: { id: placeId, name: placeRes.place.name ?? null }, staff_token: token });
  } catch (err) {
    return failWithRequestId("service-sign-in", "Couldn't open the bill. Try again.", err);
  }
});
