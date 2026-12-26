// MESITA-7877 — the one gate the three Stripe webhooks share. What differs
// between them is a parameter: this pins that each parameter reaches the
// answer, and that the four checks run in order with the exact bodies Stripe
// has always been given (a status that is not 2xx is a retry).

import { assertEquals } from "jsr:@std/assert@1";
import { receiveStripeEvent, signPayload, type StripeEventGate } from "./connect-event-signature.ts";

const SECRET = "whsec_test_7877";
const NOW = 1_800_000_000;
type Ev = { id: string };
const gate = (over: Partial<StripeEventGate<Ev>> = {}): StripeEventGate<Ev> => ({
  secretName: "STRIPE_X_WEBHOOK_SECRET",
  logTag: "[x-events]",
  logNotConfigured: true,
  isEvent: (v): v is Ev => typeof (v as Ev | null)?.id === "string",
  notEventError: "Not a Stripe event",
  ...over,
});

/** Runs `fn` and returns what it logged with console.error. */
async function logged<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string[] }> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    return { out: await fn(), lines };
  } finally {
    console.error = original;
  }
}

Deno.test("gate: secret, signature, JSON, envelope, in that order, then run", async () => {
  let ran = 0;
  const run = (_e: Ev) => (ran++, Promise.resolve({ status: 200, body: { ok: true } }));
  const raw = JSON.stringify({ id: "evt_1" });
  const signature = await signPayload(SECRET, raw, NOW);
  const input = { raw, signature, secret: SECRET, nowSec: NOW };

  // An unset secret wins over a bad signature; the env var's name is the gate's.
  const unset = await logged(() => receiveStripeEvent({ ...input, secret: "", signature: null }, gate(), run));
  assertEquals(unset.out, { status: 503, body: { ok: false, code: "not_configured", error: "STRIPE_X_WEBHOOK_SECRET is not set" } });
  assertEquals(unset.lines, ["[x-events] not_configured"]);
  const silent = await logged(() => receiveStripeEvent({ ...input, secret: "" }, gate({ logNotConfigured: false }), run));
  assertEquals([silent.out.status, silent.lines], [503, []]);

  // A bad signature wins over bad JSON and a bad envelope.
  const forged = await logged(() => receiveStripeEvent({ ...input, raw: "{", signature }, gate(), run));
  assertEquals(forged.out, { status: 400, body: { ok: false, code: "bad_signature", error: "Bad signature" } });
  assertEquals(forged.lines, ["[x-events] bad_signature"]);
  const stale = await logged(() => receiveStripeEvent({ ...input, nowSec: NOW + 301 }, gate({ logTag: "[y]" }), run));
  assertEquals(stale.out, { status: 400, body: { ok: false, code: "stale_event", error: "Signature older than 5 minutes" } });
  assertEquals(stale.lines, ["[y] stale_event"]);

  // Signed, but not JSON; signed JSON, but not the gate's envelope.
  const notJson = await receiveStripeEvent({ ...input, raw: "{", signature: await signPayload(SECRET, "{", NOW) }, gate(), run);
  assertEquals(notJson, { status: 400, body: { ok: false, error: "Invalid JSON" } });
  const other = JSON.stringify({ object: "event" });
  const notEvent = await receiveStripeEvent(
    { ...input, raw: other, signature: await signPayload(SECRET, other, NOW) },
    gate({ notEventError: "Not a Stripe v2 event" }),
    run,
  );
  assertEquals(notEvent, { status: 400, body: { ok: false, error: "Not a Stripe v2 event" } });

  assertEquals(ran, 0);
  assertEquals(await receiveStripeEvent(input, gate(), run), { status: 200, body: { ok: true } });
  assertEquals(ran, 1);
});
