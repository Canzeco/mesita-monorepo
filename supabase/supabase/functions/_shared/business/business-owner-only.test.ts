// MESITA-3120/3123: an editor edits the profile; only the owner (or Mesita
// staff) manages the team and the place's money. Each owner-only door asks
// canManage before it writes anything.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { ownerOnly } from "./place-access.ts";
import { OWNER_ONLY_LINE } from "../wallet/bids.ts";

const DOORS = [
  "business-editor-invite",
  "business-member-remove",
  "business-owner-transfer",
  // Monitor lists and payouts (MESITA-4538): owner and staff only.
  "business-place-monitor-list",
  "business-place-customers-list",
  "business-place-payouts-get",
  // An Accept takes a guest's money and cannot be undone (MESITA-6771).
  "business-bid-accept",
];

for (const door of DOORS) {
  Deno.test(`${door} refuses editors before it does anything after the access check`, async () => {
    const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
    const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    const access = code.indexOf("await requirePlaceAccess(");
    assert(access > 0, `${door} reads the caller's access`);
    const gate = code.indexOf("canManage(access.role)");
    assert(gate > access, `${door} calls canManage after the access read`);
    // MESITA-6171: the first await after the access read is the door's own
    // work (a write, an rpc, a handler); canManage must come before it.
    const next = code.indexOf("await ", access + "await requirePlaceAccess(".length);
    assert(next < 0 || gate < next, `${door}: canManage comes before the first await after requirePlaceAccess`);
  });
}

// MESITA-6771: an editor's Accept is 403 owner_only, in the words the apps show.
Deno.test("business-bid-accept refuses an editor with owner_only and the bid's own words", async () => {
  const src = await Deno.readTextFile(new URL("../../business-bid-accept/index.ts", import.meta.url));
  assert(src.includes("if (!canManage(access.role)) return ownerOnly(OWNER_ONLY_LINE);"));
  const res = ownerOnly(OWNER_ONLY_LINE);
  assertEquals(res.status, 403);
  assertEquals(await res.json(), { ok: false, code: "owner_only", error: "Only the owner can accept a bid." });
});

Deno.test("ownerOnly keeps its general words for every other door", async () => {
  assertEquals((await ownerOnly().json()).error, "Only the place's owner can do this");
});

Deno.test("business-bid-list answers can_accept from canManage, for the caller", async () => {
  const src = await Deno.readTextFile(new URL("../../business-bid-list/index.ts", import.meta.url));
  assert(src.includes("canAccept: canManage(access.role)"));
});
