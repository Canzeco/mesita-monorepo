// MESITA-7536: a team changes on its organization only. Anyone on it may take
// their own seat off; every other change is the owner's, and an editor's
// request writes nothing.

import { assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { changeOrganizationTeam } from "./organization-team.ts";

const id = (x: string) => `00000000-0000-4000-8000-00000000${x}`;
const [ORG, OWNER, EDITOR, PLACE] = ["7536", "aaaa", "bbbb", "cccc"].map(id);

function world(code = "ok") {
  const f = fakeAdmin({
    rpc: () => ({ data: { ok: code === "ok", code } }),
    table: (op) => {
      if (op.table === "organizations") return { data: { id: ORG, name: "Org", owner_id: OWNER } };
      if (op.table === "organization_places") return { data: [{ place_id: PLACE, organization_id: ORG }] };
      if (op.table === "place_members") {
        const row = { id: id("5ea7"), place_id: PLACE, consumer_id: EDITOR, role: "editor", expires_at: "infinity", revoked_at: null };
        return { data: op.single ? row : [row] };
      }
      return { data: op.single ? null : [] };
    },
  });
  const user = { id: EDITOR, email: "editor@example.com", emailLower: "editor@example.com", phone: null } as unknown as AuthedUser;
  return { f, go: (body: Record<string, unknown>) => changeOrganizationTeam({ admin: f.client, user }, { organization_id: ORG, ...body }) };
}

Deno.test("leave ends the caller's own seats, whoever the body names", async () => {
  const w = world();
  assertEquals((await w.go({ action: "leave", consumer_id: OWNER })).status, 200);
  assertEquals(w.f.rpcs[0], { name: "organization_member_set", args: { p_organization_id: ORG, p_consumer_id: EDITOR, p_role: null, p_by: "self" } });
});

Deno.test("the owner's leave is refused", async () => {
  const res = await world("cannot_change_owner").go({ action: "leave" });
  assertEquals([res.status, (await res.json()).code], [409, "cannot_change_owner"]);
});

Deno.test("an editor changes nobody else and writes nothing", async () => {
  for (const body of [
    { action: "role", consumer_id: OWNER, role: "viewer" },
    { action: "remove", consumer_id: OWNER },
    { action: "invite", email: "new@example.com", role: "editor" },
    { action: "cancel", email: "new@example.com" },
  ]) {
    const w = world();
    const res = await w.go(body);
    assertEquals([res.status, (await res.json()).code], [403, "owner_only"], body.action);
    assertEquals(w.f.rpcs.filter((r) => r.name === "organization_member_set").length, 0);
    assertEquals(w.f.ops.filter((o) => o.kind !== "select").length, 0);
  }
});
