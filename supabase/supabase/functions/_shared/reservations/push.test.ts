import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import {
  deliverPush,
  OFFER_MAX,
  OFFER_WINDOW_HOURS,
  offerUnsentReservationPushes,
  type Post,
  reservationPushMessage,
  sendReservationPush,
} from "./push.ts";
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

// ── The sender against its tables ───────────────────────────────────────────

const R1 = "00000000-0000-4000-8000-000000000001";
const R2 = "00000000-0000-4000-8000-000000000002";

const NOTICE: ReservationNotice = {
  consumerId: "c1",
  reservationId: R1,
  referenceCode: "12345678",
  outcome: "confirmed",
  placeName: "Café Central",
  placePhotos: [],
};

type Send = { attempts: number; sent_at: string | null; claimed_at: number | null };
type Notification = { consumer_id: string; kind: string; created_at: string; payload: Record<string, unknown> };
type State = {
  tokens: string[];
  sends: Map<string, Send>;
  notifications: Notification[];
  /** The database's clock, in ms. */
  clock: number;
};

function newState(tokens: string[] = []): State {
  return { tokens, sends: new Map(), notifications: [], clock: Date.parse("2026-12-04T18:00:00Z") };
}

const key = (reservationId: string, outcome: string) => `${reservationId}/${outcome}`;

/** consumer_push_tokens, consumer_push_sends, consumer_notifications and the
 *  claim. The claim is consumer_push_send_claim's rule, in one synchronous
 *  step as the database runs it in one statement (pgTAP pins the SQL itself:
 *  tests/database/consumer_push_send_claim*.test.sql). Any other table throws:
 *  the sender reads no reservation. */
function fakeAdmin(state: State) {
  const tables: string[] = [];
  const admin = {
    rpc: (fn: string, args: { p_reservation_id: string; p_outcome: string }) => {
      if (fn !== "consumer_push_send_claim") throw new Error(`unexpected rpc ${fn}`);
      const k = key(args.p_reservation_id, args.p_outcome);
      const row = state.sends.get(k);
      if (!row) {
        state.sends.set(k, { attempts: 1, sent_at: null, claimed_at: state.clock });
        return Promise.resolve({ data: true, error: null });
      }
      const free = row.claimed_at === null || row.claimed_at < state.clock - 120_000;
      if (row.sent_at || row.attempts >= 3 || !free) return Promise.resolve({ data: false, error: null });
      row.attempts += 1;
      row.claimed_at = state.clock;
      return Promise.resolve({ data: true, error: null });
    },
    from: (table: string) => {
      tables.push(table);
      if (table === "consumer_push_tokens") {
        return {
          select: () => ({
            eq: () => Promise.resolve({ data: state.tokens.map((token) => ({ token })), error: null }),
          }),
        };
      }
      if (table === "consumer_notifications") {
        const filter = { consumer: "", kind: "", since: "" };
        const query = {
          eq: (column: string, value: string) => {
            if (column === "consumer_id") filter.consumer = value;
            if (column === "kind") filter.kind = value;
            return query;
          },
          gte: (_column: string, value: string) => {
            filter.since = value;
            return query;
          },
          order: () => query,
          limit: () =>
            Promise.resolve({
              data: state.notifications
                .filter((row) =>
                  row.consumer_id === filter.consumer && row.kind === filter.kind && row.created_at >= filter.since
                )
                .sort((a, b) => b.created_at.localeCompare(a.created_at)),
              error: null,
            }),
        };
        return { select: () => query };
      }
      if (table !== "consumer_push_sends") throw new Error(`unexpected table ${table}`);
      return {
        update: (patch: { sent_at?: string; claimed_at?: null }) => {
          const where: Record<string, string> = {};
          const query = {
            eq: (column: string, value: string) => {
              where[column] = value;
              if (where.reservation_id && where.outcome) {
                const row = state.sends.get(key(where.reservation_id, where.outcome));
                if (row && "sent_at" in patch) row.sent_at = patch.sent_at ?? null;
                if (row && "claimed_at" in patch) row.claimed_at = null;
                return Promise.resolve({ error: null });
              }
              return query;
            },
          };
          return query;
        },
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

/** A provider that answers only when told to, so two sends can overlap. */
function slowPoster() {
  const bodies: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const post: Post = async (_url, init) => {
    bodies.push(init.body);
    await gate;
    return { ok: true };
  };
  return { post, bodies, release };
}

/** The Me › Notifications row an outcome wrote, `hoursAgo` before the clock. */
function notified(state: State, reservationId: string, outcome: string, hoursAgo: number, placeName = "Café Central") {
  state.notifications.push({
    consumer_id: "c1",
    kind: "reservation",
    created_at: new Date(state.clock - hoursAgo * 3_600_000).toISOString(),
    payload: { reservation_id: reservationId, outcome, place_name: placeName },
  });
}

const states = (bodies: string[]) => bodies.map((body) => JSON.parse(body)[0].data.state);

Deno.test("send: the guest's choice on Reserve is not read; a device gets the push", async () => {
  const state = newState(["ExponentPushToken[x]", "ExponentPushToken[y]"]);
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
  const send = state.sends.get(key(R1, "confirmed"));
  assertEquals(send?.attempts, 1);
  assertEquals(typeof send?.sent_at, "string");
});

Deno.test("send: no device uses up no try", async () => {
  const state = newState();
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  for (let i = 0; i < 5; i++) await sendReservationPush(admin, NOTICE, post);
  assertEquals(state.sends.size, 0);
  assertEquals(bodies.length, 0);
});

Deno.test("send: a dead provider counts each try, gives the claim back, and stops at three", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(false);
  for (let i = 0; i < 5; i++) await sendReservationPush(admin, NOTICE, post);
  assertEquals(state.sends.get(key(R1, "confirmed")), { attempts: 3, sent_at: null, claimed_at: null });
  // Three sends, each three requests of the same body; the fourth and fifth never reach Expo.
  assertEquals(bodies.length, 9);
});

Deno.test("send: a sent outcome is not sent twice", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  await sendReservationPush(admin, NOTICE, post);
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(bodies.length, 1);
  assertEquals(state.sends.get(key(R1, "confirmed"))?.attempts, 1);
});

Deno.test("send: two callers at once for one reservation and outcome deliver one push", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies, release } = slowPoster();
  // Both are in flight before Expo has answered either.
  const both = Promise.all([sendReservationPush(admin, NOTICE, post), sendReservationPush(admin, NOTICE, post)]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  release();
  await both;
  assertEquals(bodies.length, 1);
  const send = state.sends.get(key(R1, "confirmed"));
  assertEquals(send?.attempts, 1, "the caller that sent nothing used up no try");
  assertEquals(typeof send?.sent_at, "string");
});

Deno.test("send: a claim that cannot be taken, or errors, sends nothing", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  // Another sender holds the outcome right now.
  state.sends.set(key(R1, "confirmed"), { attempts: 1, sent_at: null, claimed_at: state.clock });
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(bodies.length, 0);

  // The claim function is not there yet (the function deployed before its migration).
  const broken = {
    ...admin,
    rpc: () => Promise.resolve({ data: null, error: { message: "PGRST202" } }),
  } as unknown as SupabaseClient;
  await sendReservationPush(broken, { ...NOTICE, reservationId: R2 }, post);
  assertEquals(bodies.length, 0);
});

// ── A device registers after the outcome ────────────────────────────────────

Deno.test("catch-up: an outcome with no device is pushed once when a device registers", async () => {
  const state = newState();
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);

  // The outcome: the row is written, there is no device, nothing is sent or counted.
  notified(state, R1, "confirmed", 3);
  await sendReservationPush(admin, NOTICE, post);
  assertEquals([bodies.length, state.sends.size], [0, 0]);
  // Registering nothing changes nothing.
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);

  // The device registers: the outcome arrives.
  state.tokens = ["ExponentPushToken[x]"];
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(JSON.parse(bodies[0]), [{
    to: "ExponentPushToken[x]",
    title: "Café Central",
    body: "Confirmed your table.",
    data: { place_name: "Café Central", state: "confirmed" },
  }]);

  // The app registers again on its next launch: nothing is sent twice.
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  assertEquals(bodies.length, 1);
  assertEquals(state.sends.get(key(R1, "confirmed"))?.attempts, 1);
});

Deno.test("catch-up: an outcome that reached one device is not sent again when a second registers", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "confirmed", 1);
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(bodies.length, 1);

  state.tokens = ["ExponentPushToken[x]", "ExponentPushToken[y]"];
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  assertEquals(bodies.length, 1);
});

Deno.test("catch-up: only the last day, only the newest outcome of each reservation, oldest first", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "counter_offer", 5);
  notified(state, R1, "confirmed", 2);
  notified(state, R2, "declined", 4);
  notified(state, "00000000-0000-4000-8000-000000000003", "unreachable", OFFER_WINDOW_HOURS + 1);
  // Rows this sender cannot use: another guest's, another kind, no reservation.
  state.notifications.push(
    { consumer_id: "c2", kind: "reservation", created_at: new Date(state.clock).toISOString(), payload: { reservation_id: R2, outcome: "confirmed" } },
    { consumer_id: "c1", kind: "credit_ready", created_at: new Date(state.clock).toISOString(), payload: { reservation_id: R2, outcome: "confirmed" } },
    { consumer_id: "c1", kind: "reservation", created_at: new Date(state.clock).toISOString(), payload: { outcome: "confirmed" } },
  );

  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 2);
  assertEquals(states(bodies), ["declined", "confirmed"]);
  assertEquals([...state.sends.keys()].sort(), [key(R1, "confirmed"), key(R2, "declined")]);
});

Deno.test("catch-up: at most OFFER_MAX reservations, the newest ones", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  for (let i = 0; i < OFFER_MAX + 2; i++) {
    notified(state, `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`, "confirmed", i + 1, `P${i}`);
  }
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), OFFER_MAX);
  assertEquals(bodies.map((body) => JSON.parse(body)[0].title), ["P4", "P3", "P2", "P1", "P0"]);
});

Deno.test("catch-up: the same three tries, across the outcome's send and every registration", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const dead = poster(false);
  notified(state, R1, "confirmed", 1);
  await sendReservationPush(admin, NOTICE, dead.post);
  for (let i = 0; i < 4; i++) await offerUnsentReservationPushes(admin, "c1", dead.post, new Date(state.clock));
  assertEquals(state.sends.get(key(R1, "confirmed")), { attempts: 3, sent_at: null, claimed_at: null });
  assertEquals(dead.bodies.length, 9);

  // Expo is back, and the outcome stays unsent: its tries are used.
  const live = poster(true);
  assertEquals(await offerUnsentReservationPushes(admin, "c1", live.post, new Date(state.clock)), 0);
  assertEquals(live.bodies.length, 0);
});

Deno.test("catch-up: a device registering while the outcome's own send is in flight sends nothing", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies, release } = slowPoster();
  notified(state, R1, "confirmed", 0);
  const outcome = sendReservationPush(admin, NOTICE, post);
  const registered = offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock));
  await new Promise((resolve) => setTimeout(resolve, 0));
  release();
  await outcome;
  assertEquals(await registered, 0);
  assertEquals(bodies.length, 1);
  assertEquals(state.sends.get(key(R1, "confirmed"))?.attempts, 1);
});

Deno.test("catch-up: a sender that died holding the claim loses it after two minutes", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "confirmed", 0);
  state.sends.set(key(R1, "confirmed"), { attempts: 1, sent_at: null, claimed_at: state.clock });

  state.clock += 119_000;
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  state.clock += 2_000;
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(bodies.length, 1);
  assertEquals(state.sends.get(key(R1, "confirmed"))?.attempts, 2);
});
