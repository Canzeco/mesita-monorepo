// The push policy's promises (MESITA-5697): with nothing stored every event
// type reads the spec's default, a stored true or false wins, and the answer
// is read at call time.

import { assertEquals } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { pushAllowed, type PushEventType, pushSwitchesFrom, readPushSwitches } from "./policy.ts";

/** The spec's table (Genesis L3) plus the needs-answer switch. */
const DEFAULTS = {
  voucher_principal_credited: true,
  bonus_credited: true,
  bill_payment_completed: true,
  reservation_made: true,
  reservation_finished: true,
  reservation_needs_answer: true,
  premier_renewal_reminder: true,
  premier_billing: true,
  bid_team: true,
  bid_guest: true,
  commerce_ended: true,
  guest_payouts: true,
};

/** The one chain policy.ts runs, answering with whatever `row` holds now. */
function fakeAdmin(row: () => { data: unknown; error: { message: string } | null }): SupabaseClient {
  return {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(row()) }) }) }),
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

Deno.test("nothing stored reads the defaults: every event on", () => {
  for (const raw of [null, undefined, {}, [], "x"]) {
    assertEquals(pushSwitchesFrom(raw), DEFAULTS, JSON.stringify(raw));
  }
});

Deno.test("a stored true or false wins; anything else reads the default", () => {
  assertEquals(pushSwitchesFrom({ bonus_credited: false }), { ...DEFAULTS, bonus_credited: false });
  for (const junk of ["false", 0, null, {}]) {
    assertEquals(pushSwitchesFrom({ bonus_credited: junk }), DEFAULTS, JSON.stringify(junk));
  }
  // A stored name that is not an event type is not a switch.
  assertEquals("likes" in pushSwitchesFrom({ likes: true }), false);
});

Deno.test("pushAllowed reads the saved switch at the next call, with nothing cached", async () => {
  let stored: Record<string, unknown> = {};
  const admin = fakeAdmin(() => ({ data: { notifications_config: stored }, error: null }));
  assertEquals(await pushAllowed(admin, "bill_payment_completed"), true);
  stored = { bill_payment_completed: false };
  assertEquals(await pushAllowed(admin, "bill_payment_completed"), false);
  assertEquals(await pushAllowed(admin, "reservation_made"), true);
});

Deno.test("a name that is not an event type sends nothing", async () => {
  const admin = fakeAdmin(() => ({ data: { notifications_config: { place_liked: true, toString: true } }, error: null }));
  assertEquals(await pushAllowed(admin, "place_liked" as PushEventType), false);
  assertEquals(await pushAllowed(admin, "toString" as PushEventType), false);
});

Deno.test("a failed read and a missing row read the defaults", async () => {
  const failed = fakeAdmin(() => ({ data: { notifications_config: { bonus_credited: false } }, error: { message: "42703" } }));
  assertEquals(await readPushSwitches(failed), DEFAULTS);
  const missing = fakeAdmin(() => ({ data: null, error: null }));
  assertEquals(await readPushSwitches(missing), DEFAULTS);
});
