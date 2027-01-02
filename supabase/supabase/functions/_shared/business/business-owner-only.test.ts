// MESITA-3120/3123/6944: the owner (or Mesita staff) alone manages the team
// and the place's money; a viewer changes nothing. Each gated door asks its
// role test right after the access read, before it does any work.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { canEdit, canManage, ownerOnly, seatRole } from "./place-access.ts";

const OWNER_DOORS = [
  "business-editor-invite",
  "business-member-remove",
  "business-member-role-set",
  "business-owner-transfer",
  "business-place-advances-list",
  "business-place-payouts-get",
];

// A viewer sees; these change the place or work its guests' money.
const EDITOR_DOORS = [
  "business-place-update",
  "business-place-photo-upload",
  "business-place-customers-list",
  "business-cash-receive",
];

async function gateComesFirst(door: string, gate: string) {
  const src = await Deno.readTextFile(new URL(`../../${door}/index.ts`, import.meta.url));
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  const access = code.indexOf("await requirePlaceAccess(");
  assert(access > 0, `${door} reads the caller's access`);
  const at = code.indexOf(gate);
  assert(at > access, `${door} calls ${gate} after the access read`);
  // MESITA-6171: the first await after the access read is the door's own
  // work (a write, an rpc, a handler); the gate must come before it.
  const next = code.indexOf("await ", access + "await requirePlaceAccess(".length);
  assert(next < 0 || at < next, `${door}: ${gate} comes before the first await after requirePlaceAccess`);
}

for (const door of OWNER_DOORS) {
  Deno.test(`${door} refuses editors and viewers before any work`, () => gateComesFirst(door, "canManage(access.role)"));
}
for (const door of EDITOR_DOORS) {
  Deno.test(`${door} refuses viewers before any work`, () => gateComesFirst(door, "canEdit(access.role)"));
}

Deno.test("business-place-monitor-list keeps payments and credits the owner's and vouchers and gifts off viewers", async () => {
  const src = await Deno.readTextFile(new URL("../../business-place-monitor-list/index.ts", import.meta.url));
  assert(src.includes('if (b.kind === "payments" || b.kind === "credits") {'));
  assert(src.includes("if (!canManage(access.role))"));
  assert(src.includes('} else if (b.kind !== "visits" && !canEdit(access.role)) {'));
});

Deno.test("the roles: owner manages, editor edits, viewer only sees", () => {
  assertEquals([canManage("owner"), canManage("superadmin"), canManage("editor"), canManage("viewer")], [true, true, false, false]);
  assertEquals([canEdit("owner"), canEdit("superadmin"), canEdit("editor"), canEdit("viewer")], [true, true, true, false]);
  // An unknown stored role is read as the least, never as the owner.
  assertEquals([seatRole("owner"), seatRole("editor"), seatRole("viewer"), seatRole("admin"), seatRole(null)], ["owner", "editor", "viewer", "viewer", "viewer"]);
});

Deno.test("ownerOnly keeps its general words for every other door", async () => {
  assertEquals((await ownerOnly().json()).error, "Only the place's owner can do this");
});
