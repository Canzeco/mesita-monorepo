// The flag reader's one promise (MESITA-5537): a flag is on only when the
// stored blob holds the boolean true under its name, read at call time.
// Everything else is off, because an "on" by accident shows a half-built
// feature in production, the only environment there is.

import { assertEquals } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type FlagName, flagOn, flagsFrom, readFlags } from "./flags.ts";

/** The one chain flags.ts runs, answering with whatever `row` holds now. */
function fakeAdmin(row: () => { data: unknown; error: { message: string } | null }): SupabaseClient {
  return {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(row()) }) }) }),
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

Deno.test("a missing key, false and every non-boolean read as off", () => {
  for (const raw of [null, undefined, {}, [], "genesis_onboard", { genesis_onboard: false }, { genesis_onboard: "true" }, { genesis_onboard: 1 }]) {
    assertEquals(flagsFrom(raw).genesis_onboard, false, JSON.stringify(raw));
  }
  assertEquals(flagsFrom({ genesis_onboard: true }), { credit_account_document: false, genesis_onboard: true, welcome_rules: false });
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
  assertEquals(await readFlags(failed), { credit_account_document: false, genesis_onboard: false, welcome_rules: false });
  const missing = fakeAdmin(() => ({ data: null, error: null }));
  assertEquals(await flagOn(missing, "genesis_onboard"), false);
});
