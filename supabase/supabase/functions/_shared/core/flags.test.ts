// The flag reader's one promise (MESITA-5537): a flag is on only when the
// stored blob holds the boolean true under its name, read at call time.
// Everything else is off, because an "on" by accident shows a half-built
// feature in production, the only environment there is.

import { assertEquals } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { FLAG_NAMES, type FlagName, flagOn, FLAGS, flagsFrom, type FlagStates, readFlags } from "./flags.ts";

/** Every flag off, with `on` laid over it. */
function states(on: Partial<FlagStates> = {}): FlagStates {
  return {
    bids: false,
    bill_realtime: false,
    business_language: false,
    claim_calls_live: false,
    commerce_terminate: false,
    free_test_add: false,
    genesis_partners: false,
    genesis_premier_plans: false,
    global_payouts: false,
    guest_language: false,
    instagram_verification: false,
    mini_push: false,
    place_notices: false,
    place_signal_notice: false,
    place_web_buy: false,
    place_web_pay: false,
    quick_checkout: false,
    realtime: false,
    special_vouchers: false,
    store_purchases: false,
    ...on,
  };
}

/** The one chain flags.ts runs, answering with whatever `row` holds now. */
function fakeAdmin(row: () => { data: unknown; error: { message: string } | null }): SupabaseClient {
  return {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(row()) }) }) }),
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

Deno.test("a missing key, false and every non-boolean read as off", () => {
  for (const name of FLAG_NAMES) {
    for (const raw of [null, undefined, {}, [], name, { [name]: false }, { [name]: "true" }, { [name]: 1 }, { [name]: null }]) {
      assertEquals(flagsFrom(raw)[name], false, `${name} ${JSON.stringify(raw)}`);
    }
    // On for the boolean true, and only for the flag that holds it.
    assertEquals(flagsFrom({ [name]: true }), states({ [name]: true }));
  }
});

Deno.test("the Growth switches exist; Partners is read by the partner functions (MESITA-5666, MESITA-5722)", () => {
  for (const name of ["genesis_premier_plans", "genesis_partners"] as const) {
    assertEquals(FLAG_NAMES.includes(name), true, name);
  }
  assertEquals(FLAGS.genesis_partners.reader?.includes("consumer-partner-get"), true);
});

Deno.test("a name that is not a flag reads as off, even when the blob holds it", async () => {
  const admin = fakeAdmin(() => ({ data: { feature_flags: { not_a_flag: true, toString: true } }, error: null }));
  assertEquals(await flagOn(admin, "not_a_flag" as FlagName), false);
  assertEquals(await flagOn(admin, "toString" as FlagName), false);
  assertEquals("not_a_flag" in (await readFlags(admin)), false);
});

Deno.test("a saved flag reads on at the next request, with nothing cached", async () => {
  let stored: Record<string, unknown> = {};
  const admin = fakeAdmin(() => ({ data: { feature_flags: stored }, error: null }));
  assertEquals(await flagOn(admin, "claim_calls_live"), false);
  stored = { claim_calls_live: true };
  assertEquals(await flagOn(admin, "claim_calls_live"), true);
  assertEquals(await flagOn(admin, "global_payouts"), false);
  stored = {};
  assertEquals(await flagOn(admin, "claim_calls_live"), false);
});

Deno.test("a failed read and a missing row read as all off", async () => {
  const failed = fakeAdmin(() => ({ data: { feature_flags: { claim_calls_live: true } }, error: { message: "42703" } }));
  assertEquals(await readFlags(failed), states());
  const missing = fakeAdmin(() => ({ data: null, error: null }));
  assertEquals(await flagOn(missing, "claim_calls_live"), false);
});
