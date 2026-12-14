// MESITA-6467 — the claim-gated upgrade (money path, MVP test rule): an
// Upgrade press on someone else's place is 403 place_managed_by_owner with no
// flow; an unclaimed one goes to the claim while the subscription sale is on;
// a claim EF writes claim_started only for a flow it was given and only when
// the claim actually started; claim_verified only after `verified`.

import { assertEquals } from "jsr:@std/assert@1";
import { json } from "../core/http.ts";
import type { ManagerRow } from "../business/place-access.ts";
import { afterClaimStart, afterClaimVerified, type UpgradeFunnel, upgradeNext } from "./upgrade-funnel.ts";
import { startUpgrade } from "./upgrade-start.ts";

const PLACE = "00000000-0000-4000-8000-000000006467";
const ME = "00000000-0000-4000-8000-00000000b001";
const THEM = "00000000-0000-4000-8000-00000000b002";
const FLOW = "00000000-0000-4000-8000-00000000f467";
const NOW = Date.parse("2026-12-09T12:00:00Z");

const seat = (consumer_id: string, role: "owner" | "editor", revoked_at: string | null = null): ManagerRow =>
  ({ id: crypto.randomUUID(), place_id: PLACE, consumer_id, method: "phone_code", role, verified_at: null, expires_at: "infinity", revoked_at }) as unknown as ManagerRow;

function recorder() {
  const calls: Array<{ kind: string; flowId?: string; userId: string; step?: string; placeId: string }> = [];
  const funnel: UpgradeFunnel = {
    mint: (userId, placeId) => {
      calls.push({ kind: "mint", userId, placeId });
      return Promise.resolve(FLOW);
    },
    check: () => Promise.resolve("ok"),
    step: (flowId, userId, step, placeId) => {
      calls.push({ kind: "step", flowId, userId, step, placeId });
      return Promise.resolve("written");
    },
    verified: (userId, placeId) => {
      calls.push({ kind: "verified", userId, placeId });
      return Promise.resolve("written");
    },
  };
  return { funnel, calls };
}

Deno.test("upgradeNext: my place → tier; someone else's (editor included) → managed; nobody's → claim, or tier while the sale is not claim-gated", () => {
  assertEquals(upgradeNext([seat(ME, "owner")], ME, true, NOW), "tier");
  assertEquals(upgradeNext([seat(THEM, "owner")], ME, true, NOW), "managed");
  assertEquals(upgradeNext([seat(THEM, "owner"), seat(ME, "editor")], ME, true, NOW), "managed");
  assertEquals(upgradeNext([], ME, true, NOW), "claim");
  assertEquals(upgradeNext([seat(THEM, "owner", "2026-12-01T00:00:00Z")], ME, true, NOW), "claim");
  assertEquals(upgradeNext([], ME, false, NOW), "tier");
  // MESITA-6931: the one-time sale is anyone's, on any place.
  assertEquals(upgradeNext([seat(THEM, "owner")], ME, false, NOW), "tier");
  assertEquals(upgradeNext([seat(THEM, "owner"), seat(ME, "editor")], ME, false, NOW), "tier");
});

async function press(seats: ManagerRow[], claimGated = true, place = { result: "ok" as const, level: 0, name: "Taqueria" }) {
  const r = recorder();
  const res = await startUpgrade({
    place: () => Promise.resolve(place as never),
    seats: () => Promise.resolve(seats),
    claimGated: () => Promise.resolve(claimGated),
    funnel: r.funnel,
    now: () => NOW,
  }, ME, PLACE);
  return { status: res.status, body: await res.json() as Record<string, unknown>, calls: r.calls };
}

Deno.test("Upgrade on a place claimed by someone else: 403 place_managed_by_owner, no flow minted", async () => {
  const r = await press([seat(THEM, "owner")]);
  assertEquals(r.status, 403);
  assertEquals(r.body.code, "place_managed_by_owner");
  assertEquals(r.calls, []);
});

Deno.test("Upgrade on an unclaimed place starts the claim with a flow minted for the caller", async () => {
  const r = await press([]);
  assertEquals(r.status, 200);
  assertEquals(r.body, { ok: true, next: "claim", flow_id: FLOW });
  assertEquals(r.calls, [{ kind: "mint", userId: ME, placeId: PLACE }]);
});

Deno.test("Upgrade on my own place goes straight to the tier", async () => {
  const r = await press([seat(ME, "owner")]);
  assertEquals(r.body, { ok: true, next: "tier", flow_id: FLOW });
});

Deno.test("a place that is not on Mesita answers its refusal and mints nothing", async () => {
  const r = await press([], true, { result: "refused", code: "not_found", level: 0, name: null } as never);
  assertEquals(r.body.code, "not_found");
  assertEquals(r.calls, []);
});

Deno.test("claim_started: only with a flow, only once the claim started; a claim with no flow writes no row", async () => {
  const rang = json({ ok: true, outcome: "calling", masked_phone: "•• 12", minutes: 10, test: true });

  const a = recorder();
  await afterClaimStart(a.funnel, rang, { sentFlowId: FLOW, userId: ME, placeId: PLACE, started: ["calling"] });
  assertEquals(a.calls, [{ kind: "step", flowId: FLOW, userId: ME, step: "claim_started", placeId: PLACE }]);

  const b = recorder();
  await afterClaimStart(b.funnel, rang, { sentFlowId: undefined, userId: ME, placeId: PLACE, started: ["calling"] });
  await afterClaimStart(b.funnel, rang, { sentFlowId: "not-a-uuid", userId: ME, placeId: PLACE, started: ["calling"] });
  assertEquals(b.calls, []);

  const c = recorder();
  const refused = json({ ok: false, code: "claimed", error: "Someone else already runs this place" }, 409);
  const same = await afterClaimStart(c.funnel, refused, { sentFlowId: FLOW, userId: ME, placeId: PLACE, started: ["calling"] });
  await afterClaimStart(c.funnel, json({ ok: true, outcome: "already_owner" }), { sentFlowId: FLOW, userId: ME, placeId: PLACE, started: ["calling"] });
  assertEquals(c.calls, []);
  assertEquals(same.status, 409, "the claim's own answer is returned untouched");
  assertEquals((await same.json()).code, "claimed");
});

Deno.test("claim_verified: only after the claim answered verified", async () => {
  const a = recorder();
  await afterClaimVerified(a.funnel, json({ ok: true, outcome: "verified" }), { userId: ME, placeId: PLACE });
  assertEquals(a.calls, [{ kind: "verified", userId: ME, placeId: PLACE }]);

  const b = recorder();
  await afterClaimVerified(b.funnel, json({ ok: false, code: "wrong_code", tries_left: 3 }, 400), { userId: ME, placeId: PLACE });
  assertEquals(b.calls, []);
});
