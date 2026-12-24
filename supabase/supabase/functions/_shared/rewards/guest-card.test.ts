// What a guest holds stays theirs (MESITA-7731): a full card is shown with its
// QR under every switch, a part-filled one keeps its count and shows no QR
// while it cannot be scanned, and nothing asks for the key without a QR.

import { assertEquals } from "jsr:@std/assert@1";
import { cardState, type CardState, guestCard } from "./guest-card.ts";
import type { MembershipRow, RewardPlace, RewardSettings } from "./rewards.ts";

const card = (over: Partial<MembershipRow> = {}): MembershipRow => ({
  id: "11111111-2222-4333-8444-555555555555", place_id: "p", consumer_id: "c", visits: 3, visits_to_fill: 8, cycle: 1, last_visit_day: null,
  full_at: null, code_epoch: 0, joined_at: "t", left_at: null, ...over,
});
const WHO = { none: null, member: card(), full: card({ visits: 8, full_at: "t" }), left: card({ left_at: "t" }), left_full: card({ visits: 8, full_at: "t", left_at: "t" }) };

// [who, Rewards on & place on, Rewards on & place off, Rewards off]
const TABLE: [keyof typeof WHO, CardState | null, CardState | null, CardState | null][] = [
  ["none", "preview", null, null],
  ["member", "active", "place_off", "paused"],
  ["full", "full", "full", "full"],
  ["left", "left", null, null],
  ["left_full", "left_full", "left_full", "left_full"],
];

Deno.test("state: every card under every switch", () => {
  for (const [who, on, placeOff, off] of TABLE) {
    assertEquals(cardState({ rewards: true, place: true }, WHO[who]), on, who);
    assertEquals(cardState({ rewards: true, place: false }, WHO[who]), placeOff, `${who}, place off`);
    for (const place of [true, false]) assertEquals(cardState({ rewards: false, place }, WHO[who]), off, `${who}, Rewards off`);
  }
});

const place: RewardPlace = { id: "p", name: "Casa", slug: "casa", photo: null, premier: true, open: true };
const settings: RewardSettings = { saved: true, enabled: true, visits_to_fill: 5, reward_line: "A coffee", nearby_notice: true, updated_at: "s" };
const answer = async (on: boolean, m: MembershipRow | null, over: { place?: RewardPlace | null; key?: string | null; enabled?: boolean; stampsOnly?: boolean } = {}) => {
  let asked = 0;
  let drawn = 0;
  const key = over.key === undefined ? "s" : over.key;
  const res = await guestCard({ on, premierOn: true }, over.place === undefined ? place : over.place, { ...settings, enabled: over.enabled ?? true }, m, () => {
    asked++;
    return key ?? new Response(JSON.stringify({ code: "not_ready" }), { status: 503 });
  }, ({ filled, total }) => {
    drawn++;
    return Promise.resolve(`${filled}-of-${total}`);
  }, over.stampsOnly);
  return { status: res.status, body: await res.json(), asked, drawn };
};

Deno.test("answer: a QR only on a card that can be scanned, and the key asked only then", async () => {
  for (const [on, m, state, qr, rejoin] of [
    [true, WHO.none, "preview", false, false],
    [true, WHO.member, "active", true, false],
    [true, WHO.left, "left", false, true],
    [true, WHO.left_full, "left_full", true, true],
    [false, WHO.member, "paused", false, false],
    [false, WHO.full, "full", true, false],
    [false, WHO.left_full, "left_full", true, false],
  ] as const) {
    const r = await answer(on, m);
    assertEquals([r.status, r.body.state, r.body.can_rejoin, r.asked], [200, state, rejoin, qr ? 1 : 0], state);
    assertEquals(typeof r.body.member?.code === "string" && r.body.member.url.endsWith(`/card/${r.body.member.code}`), qr, state);
    if (m) assertEquals(r.body.member.visits, m.visits);
    // The picture shows the guest's own count and number, else the place's empty card.
    assertEquals(r.body.picture, m ? `${m.visits}-of-8` : "0-of-5");
  }
});

Deno.test("answer: the place's card off, or the place closed: a count and no QR, unless the card is full", async () => {
  for (const over of [{ enabled: false }, { place: { ...place, open: false } }]) {
    const kept = await answer(true, WHO.member, over);
    assertEquals([kept.body.state, kept.body.member.visits, kept.body.member.code, kept.body.member.url, kept.asked], ["place_off", 3, null, null, 0]);
    for (const [m, state] of [[WHO.full, "full"], [WHO.left_full, "left_full"]] as const) {
      const owed = await answer(true, m, over);
      assertEquals([owed.body.state, typeof owed.body.member.code, owed.asked], [state, "string", 1]);
    }
  }
});

Deno.test("answer: without the key the preview and the kept card still show, a QR is not_ready", async () => {
  assertEquals((await answer(true, WHO.none, { key: null })).status, 200);
  assertEquals((await answer(false, WHO.member, { key: null })).status, 200);
  assertEquals((await answer(true, WHO.member, { key: null })).status, 503);
});

// MESITA-7772: the phone's loyalty card shows the count and never the QR.
Deno.test("answer: stamps only carries the count with no QR and no picture, and never asks the key", async () => {
  for (const [m, state] of [[WHO.member, "active"], [WHO.full, "full"], [WHO.left_full, "left_full"]] as const) {
    const r = await answer(true, m, { key: null, stampsOnly: true });
    assertEquals([r.status, r.body.state, r.body.member.visits, r.body.member.code, r.body.member.url, r.body.picture, r.asked, r.drawn], [200, state, m.visits, null, null, null, 0, 0]);
  }
  assertEquals((await answer(false, WHO.left, { stampsOnly: true })).body.code, "not_available");
});

Deno.test("answer: no card says why: the place has none, or Rewards is off", async () => {
  assertEquals((await answer(true, null, { place: { ...place, open: false } })).body.code, "no_card");
  assertEquals((await answer(true, null, { place: null })).body.code, "no_card");
  assertEquals((await answer(false, WHO.left)).body.code, "not_available");
});
