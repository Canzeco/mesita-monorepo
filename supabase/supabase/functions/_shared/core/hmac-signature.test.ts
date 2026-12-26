// The one signature check behind two webhooks (MESITA-7882): what each
// provider's own tests (wallet/connect-events.test.ts,
// reservations/reservation-call-outcome.test.ts) do not pin, the scheme tag
// and each default tolerance.

import { assertEquals } from "jsr:@std/assert@1";
import { signElevenPayload, verifyElevenSignature } from "../reservations/call-signature.ts";
import { signPayload, verifyStripeSignature } from "../wallet/connect-event-signature.ts";

const SECRET = "whsec_test";
const RAW = '{"id":"evt_1"}';
const NOW = 1_800_000_000;
const BAD = { ok: false, code: "bad_signature" } as const;
const STALE = { ok: false, code: "stale_event" } as const;

Deno.test("signature: a valid signature under the other provider's scheme tag is refused", async () => {
  const stripe = await signPayload(SECRET, RAW, NOW);
  const eleven = await signElevenPayload(SECRET, RAW, NOW);
  assertEquals(stripe.startsWith(`t=${NOW},v1=`), true);
  assertEquals(eleven.startsWith(`t=${NOW},v0=`), true);
  assertEquals(await verifyStripeSignature(RAW, eleven, SECRET, NOW), BAD);
  assertEquals(await verifyElevenSignature(RAW, stripe, SECRET, NOW), BAD);
  assertEquals(await verifyStripeSignature(RAW, stripe, SECRET, NOW), { ok: true });
  assertEquals(await verifyElevenSignature(RAW, eleven, SECRET, NOW), { ok: true });
});

Deno.test("signature: Stripe's window stays 300 s and ElevenLabs' 1800 s, to the second", async () => {
  const stripe = await signPayload(SECRET, RAW, NOW);
  const eleven = await signElevenPayload(SECRET, RAW, NOW);
  assertEquals(await verifyStripeSignature(RAW, stripe, SECRET, NOW + 300), { ok: true });
  assertEquals(await verifyStripeSignature(RAW, stripe, SECRET, NOW + 301), STALE);
  assertEquals(await verifyStripeSignature(RAW, stripe, SECRET, NOW - 301), STALE);
  assertEquals(await verifyElevenSignature(RAW, eleven, SECRET, NOW + 1800), { ok: true });
  assertEquals(await verifyElevenSignature(RAW, eleven, SECRET, NOW + 1801), STALE);
  assertEquals(await verifyElevenSignature(RAW, eleven, SECRET, NOW - 1801), STALE);
});

Deno.test("signature: any one of several signatures passes, in either hex case; the other scheme's part is ignored", async () => {
  const stripe = await signPayload(SECRET, RAW, NOW);
  const sig = stripe.split("v1=")[1];
  const wrong = "0".repeat(64);
  assertEquals(await verifyStripeSignature(RAW, `t=${NOW},v1=${wrong},v1=${sig.toUpperCase()}`, SECRET, NOW), { ok: true });
  assertEquals(await verifyStripeSignature(RAW, `t=${NOW},v1=${wrong},v0=${sig}`, SECRET, NOW), BAD);
  assertEquals(await verifyElevenSignature(RAW, `t=${NOW}, v1=${wrong}, v0=${sig.toUpperCase()}`, SECRET, NOW), { ok: true });
  assertEquals(await verifyElevenSignature(RAW, `t=${NOW},v0=${wrong},v1=${sig}`, SECRET, NOW), BAD);
});
