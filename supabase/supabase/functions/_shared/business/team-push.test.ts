// The team's phone switches (MESITA-6552): nothing stored hears every event,
// a request keeps only known events set to true or false, and saving one
// switch never resets the others (a wrong merge would silently silence a
// member's Payout pushes).

import { assertEquals } from "jsr:@std/assert@1";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { mergeTeamSwitches, readTeamSwitches, teamSwitchesFrom, teamSwitchPatch } from "./team-push.ts";

const PLACE = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";

Deno.test("nothing stored reads every event on", () => {
  const all = { new_bid: true, voucher_sold: true, table_request: true, payout: true };
  assertEquals(teamSwitchesFrom({}), all);
  assertEquals(teamSwitchesFrom(null), all);
  assertEquals(teamSwitchesFrom([]), all);
});

Deno.test("a stored false wins; unknown keys and non-booleans read the default", () => {
  assertEquals(teamSwitchesFrom({ payout: false, x: 1, new_bid: "no" }), {
    new_bid: true,
    voucher_sold: true,
    table_request: true,
    payout: false,
  });
});

Deno.test("a request keeps only known events with boolean values", () => {
  assertEquals(teamSwitchPatch({ payout: false, x: true, new_bid: "no", table_request: 0 }), { payout: false });
  assertEquals(teamSwitchPatch({}), null);
  assertEquals(teamSwitchPatch([]), null);
  assertEquals(teamSwitchPatch(null), null);
  assertEquals(teamSwitchPatch({ x: true }), null);
});

Deno.test("saving one switch keeps the other stored switches, on the caller's live seat only", async () => {
  let stored: Record<string, unknown> = { payout: false, voucher_sold: false };
  const admin = fakeAdmin({
    table: (op) => {
      assertEquals(op.table, "place_members");
      assertEquals(op.filters, { place_id: PLACE, consumer_id: MEMBER, "revoked_at:is": null });
      if (op.kind === "update") {
        stored = (op.payload as { notify: Record<string, unknown> }).notify;
        return { data: { notify: stored } };
      }
      return { data: { notify: stored } };
    },
  });
  const res = await mergeTeamSwitches(admin.client, PLACE, MEMBER, { new_bid: false });
  const expected = { new_bid: false, voucher_sold: false, table_request: true, payout: false };
  assertEquals(res, { ok: true, switches: expected });
  assertEquals(stored, expected);
  assertEquals(admin.ops.map((o) => o.kind), ["select", "update"]);
});

Deno.test("no live seat writes nothing", async () => {
  const admin = fakeAdmin({ table: () => ({ data: null }) });
  const res = await mergeTeamSwitches(admin.client, PLACE, MEMBER, { payout: true });
  assertEquals(res, { ok: false, reason: "no_seat" });
  assertEquals(admin.ops.map((o) => o.kind), ["select"]);
});

Deno.test("a failed read writes nothing", async () => {
  const admin = fakeAdmin({ table: () => ({ error: { message: "boom" } }) });
  const res = await mergeTeamSwitches(admin.client, PLACE, MEMBER, { payout: true });
  assertEquals(res.ok, false);
  assertEquals(res.ok === false && res.reason, "read_failed");
  assertEquals(admin.ops.map((o) => o.kind), ["select"]);
});

// MESITA-6589: Mesita staff with a live seat get and save their own switches,
// like any member. placeAccess answers manager: null for staff, seat or not,
// so the two doors must decide by the seat (these helpers), never by
// access.manager.
Deno.test("a staff caller with a live seat reads and saves their switches; the doors never gate on access.manager", async () => {
  const STAFF = "33333333-3333-4333-8333-333333333333";
  let stored: Record<string, unknown> = {};
  const admin = fakeAdmin({
    table: (op) => {
      assertEquals(op.filters, { place_id: PLACE, consumer_id: STAFF, "revoked_at:is": null });
      if (op.kind === "update") stored = (op.payload as { notify: Record<string, unknown> }).notify;
      return { data: { notify: stored } };
    },
  });
  const all = { new_bid: true, voucher_sold: true, table_request: true, payout: true };
  assertEquals(await readTeamSwitches(admin.client, PLACE, STAFF), all);
  assertEquals(await mergeTeamSwitches(admin.client, PLACE, STAFF, { new_bid: false }), {
    ok: true,
    switches: { ...all, new_bid: false },
  });

  for (const door of ["business-place-get", "business-notifications-set"]) {
    const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
    const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    const helper = door === "business-place-get" ? "readTeamSwitches(" : "mergeTeamSwitches(";
    const at = code.indexOf(helper);
    assertEquals(at > 0, true, `${door} calls ${helper}`);
    assertEquals(/access\.manager\s*\)?\s*\?\s*readTeamSwitches|!access\.manager\)/.test(code), false, `${door} gates the switches on access.manager`);
    const near = code.slice(Math.max(0, at - 300), at); // a gate comes before the call
    assertEquals(near.includes("access.manager"), false, `${door} mentions access.manager just before ${helper}`);
  }
});
