// The flag reader's one promise (MESITA-5537): a flag is on only when the
// stored blob holds the boolean true under its name, read at call time.
// Everything else is off, because an "on" by accident shows a half-built
// feature in production, the only environment there is.

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { FLAG_NAMES, type FlagName, flagOn, flagOnOrThrow, FLAGS, flagsFrom, type FlagStates, readFlags } from "./flags.ts";

/** Every flag off, with `on` laid over it. */
function states(on: Partial<FlagStates> = {}): FlagStates {
  return {
    bill_realtime: false,
    business_language: false,
    claim_calls_live: false,
    credit_account_document: false,
    genesis_onboard: false,
    genesis_partners: false,
    genesis_premier_plans: false,
    guest_language: false,
    instagram_verification: false,
    realtime: false,
    story_reward: false,
    waiter_codes: false,
    welcome_rules: false,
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
  assertEquals(FLAGS.genesis_partners.reader?.includes("consumer-partner-onboarding-start"), true);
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
  assertEquals(await flagOn(admin, "genesis_onboard"), false);
  stored = { genesis_onboard: true };
  assertEquals(await flagOn(admin, "genesis_onboard"), true);
  assertEquals(await flagOn(admin, "credit_account_document"), false);
  stored = {};
  assertEquals(await flagOn(admin, "genesis_onboard"), false);
});

Deno.test("a failed read and a missing row read as all off", async () => {
  const failed = fakeAdmin(() => ({ data: { feature_flags: { genesis_onboard: true } }, error: { message: "42703" } }));
  assertEquals(await readFlags(failed), states());
  const missing = fakeAdmin(() => ({ data: null, error: null }));
  assertEquals(await flagOn(missing, "genesis_onboard"), false);
});

Deno.test("the fail-closed read throws on a failed read, and reads like flagOn otherwise (MESITA-5933)", async () => {
  const failed = fakeAdmin(() => ({ data: null, error: { message: "timeout" } }));
  await assertRejects(() => flagOnOrThrow(failed, "waiter_codes"), Error, "app_config: timeout");
  assertEquals(await flagOnOrThrow(fakeAdmin(() => ({ data: { feature_flags: { waiter_codes: true } }, error: null })), "waiter_codes"), true);
  assertEquals(await flagOnOrThrow(fakeAdmin(() => ({ data: { feature_flags: { waiter_codes: "true" } }, error: null })), "waiter_codes"), false);
  assertEquals(await flagOnOrThrow(fakeAdmin(() => ({ data: null, error: null })), "waiter_codes"), false);
});
