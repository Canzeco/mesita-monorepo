// MESITA-7447, MESITA-7554: a join request is answered by its place's owner
// alone, and the seat it gives is on that place only.

import { assertEquals } from "jsr:@std/assert@1";
import type { AuthedUser } from "../core/auth.ts";
import { fakeAdmin } from "../testing/fake-admin.ts";
import { decideJoinRequest } from "./join-requests.ts";

const id = (x: string) => `00000000-0000-4000-8000-00000000${x}`;
const [REQUEST, ME, PLACE, ASKER] = ["7554", "aaaa", "cccc", "dddd"].map(id);

function world(role: "owner" | "editor", code = "ok") {
  const f = fakeAdmin({
    rpc: () => ({ data: { ok: code === "ok", code, consumer_id: ASKER } }),
    table: (op) => {
      if (op.table === "place_join_requests") return { data: { place_id: PLACE } };
      if (op.table === "place_members") return { data: { id: id("5ea7"), place_id: PLACE, consumer_id: ME, role, expires_at: "infinity", revoked_at: null } };
      return { data: op.single ? null : [] };
    },
  });
  const user = { id: ME, email: "me@example.com", emailLower: "me@example.com", phone: null } as unknown as AuthedUser;
  return { f, go: (body: Record<string, unknown>) => decideJoinRequest({ admin: f.client, user }, { request_id: REQUEST, ...body }) };
}

Deno.test("the owner lets someone in on the request's own place", async () => {
  const w = world("owner");
  assertEquals((await w.go({ action: "accept", role: "viewer" })).status, 200);
  assertEquals(w.f.rpcs[0], { name: "place_join_decide", args: { p_place_id: PLACE, p_request_id: REQUEST, p_role: "viewer", p_actor: ME, p_by: "me@example.com" } });
});

Deno.test("an editor answers nothing and writes nothing", async () => {
  const w = world("editor");
  const res = await w.go({ action: "accept", role: "editor" });
  assertEquals([res.status, (await res.json()).code], [403, "owner_only"]);
  assertEquals(w.f.rpcs.length, 0);
});

Deno.test("an answered request is gone", async () => {
  const res = await world("owner", "not_found").go({ action: "decline" });
  assertEquals([res.status, (await res.json()).code], [404, "not_found"]);
});
