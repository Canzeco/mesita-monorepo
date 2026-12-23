// The capability reader's promise (MESITA-7700): a stored boolean is the
// state, and everything else is the default (reservations, payments and
// premier on, card and rewards off), so a failed read neither hides a product that
// exists nor opens one that does not. And the lock: a door refuses with 404
// not_available only while its capability is off.

import { assertEquals } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { capabilitiesFrom, CAPABILITY_DEFAULTS, CAPABILITY_NAMES, capabilityRefusal, readCapabilities, readSwitches, rewardsOn } from "./capabilities.ts";

function fakeAdmin(row: () => { data: unknown; error: { message: string } | null }): SupabaseClient {
  return {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(row()) }) }) }),
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

Deno.test("with nothing stored, Mesita is as it is today: three on, Rewards off", () => {
  assertEquals(CAPABILITY_DEFAULTS, { reservations: true, payments: true, card: false, premier: true, rewards: false });
  for (const raw of [null, undefined, {}, [], "x", 1]) assertEquals(capabilitiesFrom(raw), CAPABILITY_DEFAULTS);
});

Deno.test("a stored boolean is the state; anything else is the default", () => {
  assertEquals(capabilitiesFrom({ payments: false, rewards: true }), { reservations: true, payments: false, card: false, premier: true, rewards: true });
  for (const name of CAPABILITY_NAMES) {
    for (const bad of ["false", 0, null, "off", {}]) {
      assertEquals(capabilitiesFrom({ [name]: bad })[name], CAPABILITY_DEFAULTS[name], `${name}: ${JSON.stringify(bad)} switched it`);
    }
  }
});

Deno.test("a failed or thrown read answers the defaults", async () => {
  assertEquals(await readCapabilities(fakeAdmin(() => ({ data: null, error: { message: "down" } }))), CAPABILITY_DEFAULTS);
  assertEquals(await readCapabilities(fakeAdmin(() => { throw new Error("boom"); })), CAPABILITY_DEFAULTS);
  assertEquals(await readCapabilities(fakeAdmin(() => ({ data: null, error: null }))), CAPABILITY_DEFAULTS);
});

Deno.test("a door refuses 404 not_available only while its capability is off, read at call time", async () => {
  let stored: unknown = {};
  const admin = fakeAdmin(() => ({ data: { capabilities_config: stored }, error: null }));
  assertEquals(await capabilityRefusal(admin, "payments"), null);
  stored = { payments: false };
  const res = await capabilityRefusal(admin, "payments");
  assertEquals(res?.status, 404);
  assertEquals(await res?.json(), { ok: false, code: "not_available", capability: "payments", error: "Payments are not available right now." });
  assertEquals(await capabilityRefusal(admin, "reservations"), null);
  assertEquals((await capabilityRefusal(admin, "rewards"))?.status, 404);
  stored = { payments: true };
  assertEquals(await capabilityRefusal(admin, "payments"), null);
});

Deno.test("Rewards test places: the list opens Rewards there and nowhere else, and a bad entry opens nothing", async () => {
  const A = "11111111-2222-4333-8444-555555555555";
  const B = "99999999-2222-4333-8444-555555555555";
  const at = async (raw: unknown) => {
    const s = await readSwitches(fakeAdmin(() => ({ data: { capabilities_config: raw }, error: null })));
    return s && [rewardsOn(s, A), rewardsOn(s, B)];
  };
  assertEquals(await at({ rewards_test_places: [A] }), [true, false]);
  assertEquals(await at({ rewards_test_places: [A.toUpperCase(), "nope", 5, null] }), [true, false]);
  assertEquals(await at({ rewards: true, rewards_test_places: [A] }), [true, true]);
  for (const bad of [undefined, null, [], "x", {}, true]) assertEquals(await at({ rewards_test_places: bad }), [false, false]);
  // A failed read is no answer, so a door says try again instead of off.
  assertEquals(await readSwitches(fakeAdmin(() => ({ data: null, error: { message: "down" } }))), null);
  // The apps' answer never carries the list.
  assertEquals(Object.keys(await readCapabilities(fakeAdmin(() => ({ data: { capabilities_config: { rewards_test_places: [A] } }, error: null })))).sort(), [...CAPABILITY_NAMES].sort());
});
