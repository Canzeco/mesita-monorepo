// MESITA-6166: Retry settle on a bill's hold row (a payment with a bill_id and
// no Stripe session or intent) answers 409 nothing_to_settle and releases
// nothing: no reopen, no update, no settle.
import { assertEquals } from "jsr:@std/assert@1";
import { retrySettle } from "./retry-settle.ts";
import { fakeAdmin, type FakeOp } from "../testing/fake-admin.ts";

Deno.test("Retry settle on a bill hold with no Stripe ids answers 409 and releases nothing", async () => {
  const prev = Deno.env.get("STRIPE_SECRET_KEY_TEST");
  Deno.env.set("STRIPE_SECRET_KEY_TEST", "sk_test_fake");
  try {
    const a = fakeAdmin({
      table: (op: FakeOp) => ({
        data: op.table === "wallet_payments"
          ? {
            id: "11111111-1111-4111-8111-111111111111", consumer_id: "c", place_id: "p", stripe_checkout_session_id: null,
            stripe_payment_intent_id: null, bill_id: "22222222-2222-4222-8222-222222222222", stripe_account_id: null,
            created_at: new Date().toISOString(), expires_at: null, settle_tries: 5, status: "needs_review", livemode: false,
            paid_at: null, uncovered_cents: 0,
          }
          : null,
      }),
    });
    const res = await retrySettle({ admin: a.client, userId: "u" }, { kind: "payment", id: "11111111-1111-4111-8111-111111111111" });
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "nothing_to_settle");
    assertEquals(a.ops.filter((op) => op.kind !== "select"), []);
    assertEquals(a.rpcs, []);
  } finally {
    if (prev === undefined) Deno.env.delete("STRIPE_SECRET_KEY_TEST");
    else Deno.env.set("STRIPE_SECRET_KEY_TEST", prev);
  }
});
