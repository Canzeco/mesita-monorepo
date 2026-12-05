import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import { deliverPush, type Post, reservationPushMessage, sendReservationPush } from "./push.ts";
import type { ReservationNotice, ReservationOutcome } from "./reservation-notification.ts";

Deno.test("the push is the place name over what it did, and nothing else", () => {
  const message = reservationPushMessage("Café Central", "confirmed");
  assertEquals(message, {
    title: "Café Central",
    body: "Confirmed your table.",
    data: { place_name: "Café Central", state: "confirmed" },
  });
  assertEquals("amount" in message.data, false);
  assertEquals(JSON.stringify(message).includes("http"), false);
});

Deno.test("a missing place name still says what happened", () => {
  const message = reservationPushMessage("(unnamed)", "declined");
  assertEquals(message.title, "Mesita");
  assertEquals(message.body, "The place couldn't take your table.");
  assertEquals(message.data, { state: "declined" });
});

Deno.test("no outcome shows its state word on the locked screen", () => {
  const outcomes: ReservationOutcome[] = [
    "confirmed",
    "counter_offer",
    "declined",
    "unreachable",
    "unresolved",
    "place_cancelled",
    "change_proposed",
  ];
  const bodies = new Set<string>();
  for (const outcome of outcomes) {
    const { body, data } = reservationPushMessage("A", outcome);
    assertEquals(data.state, outcome);
    assertEquals(body.includes("_"), false, outcome);
    assertEquals(body.toLowerCase() === outcome, false, outcome);
    assertEquals(body.endsWith("."), true, outcome);
    assertEquals(body === "Updated your reservation.", false, outcome);
    bodies.add(body);
  }
  assertEquals(bodies.size, outcomes.length);
});

Deno.test("a dead provider is tried three times and then stops", async () => {
  let calls = 0;
  const sent = await deliverPush(["ExponentPushToken[x]"], reservationPushMessage("A", "confirmed"), () => {
    calls += 1;
    return Promise.resolve({ ok: false });
  });
  assertEquals(sent, false);
  assertEquals(calls, 3);
});

Deno.test("the first success is not sent again", async () => {
  let calls = 0;
  const sent = await deliverPush(["ExponentPushToken[x]"], reservationPushMessage("A", "confirmed"), () => {
    calls += 1;
    return Promise.resolve({ ok: true });
  });
  assertEquals([sent, calls], [true, 1]);
});

Deno.test("no token means no request", async () => {
  let calls = 0;
  const sent = await deliverPush(["", ""], reservationPushMessage("A", "confirmed"), () => {
    calls += 1;
    return Promise.resolve({ ok: true });
  });
  assertEquals([sent, calls], [false, 0]);
});

// ── sendReservationPush against the two push tables ─────────────────────────

const NOTICE: ReservationNotice = {
  consumerId: "c1",
  reservationId: "r1",
  referenceCode: "12345678",
  outcome: "confirmed",
  placeName: "Café Central",
  placePhotos: [],
};

type Send = { attempts: number; sent_at: string | null };

/** consumer_push_sends (one row, for r1 + confirmed) and consumer_push_tokens.
 *  Any other table throws: the sender reads no reservation. */
function fakeAdmin(state: { send: Send | null; tokens: string[] }) {
  const tables: string[] = [];
  const admin = {
    from: (table: string) => {
      tables.push(table);
      if (table === "consumer_push_tokens") {
        return {
          select: () => ({
            eq: () => Promise.resolve({ data: state.tokens.map((token) => ({ token })), error: null }),
          }),
        };
      }
      if (table !== "consumer_push_sends") throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: state.send, error: null }) }) }),
        }),
        upsert: (row: { attempts: number }) => {
          state.send = { attempts: row.attempts, sent_at: state.send?.sent_at ?? null };
          return Promise.resolve({ error: null });
        },
        update: (patch: { sent_at: string }) => ({
          eq: () => ({
            eq: () => {
              if (state.send) state.send.sent_at = patch.sent_at;
              return Promise.resolve({ error: null });
            },
          }),
        }),
      };
    },
  } as unknown as SupabaseClient;
  return { admin, tables };
}

function poster(ok: boolean) {
  const bodies: string[] = [];
  const post: Post = (_url, init) => {
    bodies.push(init.body);
    return Promise.resolve({ ok });
  };
  return { post, bodies };
}

Deno.test("send: the guest's choice on Reserve is not read; a device gets the push", async () => {
  const state = { send: null as Send | null, tokens: ["ExponentPushToken[x]", "ExponentPushToken[y]"] };
  const { admin, tables } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(tables.includes("reservations"), false);
  assertEquals(bodies.length, 1);
  assertEquals(JSON.parse(bodies[0]), [
    {
      to: "ExponentPushToken[x]",
      title: "Café Central",
      body: "Confirmed your table.",
      data: { place_name: "Café Central", state: "confirmed" },
    },
    {
      to: "ExponentPushToken[y]",
      title: "Café Central",
      body: "Confirmed your table.",
      data: { place_name: "Café Central", state: "confirmed" },
    },
  ]);
  assertEquals(state.send?.attempts, 1);
  assertEquals(typeof state.send?.sent_at, "string");
});

Deno.test("send: no device uses up no try, and the send goes out once one registers", async () => {
  const state = { send: null as Send | null, tokens: [] as string[] };
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  for (let i = 0; i < 5; i++) await sendReservationPush(admin, NOTICE, post);
  assertEquals(state.send, null);
  assertEquals(bodies.length, 0);

  state.tokens = ["ExponentPushToken[x]"];
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(bodies.length, 1);
  assertEquals(state.send?.attempts, 1);
  assertEquals(typeof state.send?.sent_at, "string");
});

Deno.test("send: a dead provider counts each try and stops at three", async () => {
  const state = { send: null as Send | null, tokens: ["ExponentPushToken[x]"] };
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(false);
  for (let i = 0; i < 5; i++) await sendReservationPush(admin, NOTICE, post);
  assertEquals(state.send, { attempts: 3, sent_at: null });
  // Three sends, each three requests of the same body; the fourth and fifth never reach Expo.
  assertEquals(bodies.length, 9);
});

Deno.test("send: a sent outcome is not sent twice", async () => {
  const state = { send: null as Send | null, tokens: ["ExponentPushToken[x]"] };
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  await sendReservationPush(admin, NOTICE, post);
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(bodies.length, 1);
  assertEquals(state.send?.attempts, 1);
});
