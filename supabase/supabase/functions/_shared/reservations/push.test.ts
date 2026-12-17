import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import { OFFER_MAX, OFFER_WINDOW_HOURS, offerUnsentPushes, type Post } from "../notifications/push.ts";
import type { PushEventType } from "../notifications/policy.ts";
import { PUSH_LOCALES } from "../notifications/push-text.ts";
import {
  reservationCatchUp,
  reservationEventType,
  reservationPushMessage,
  sendReservationPush,
} from "./push.ts";
import type { ReservationNotice, ReservationOutcome } from "./reservation-notification.ts";

/** A device just registered: the one sender's catch-up with the reservation
 *  source alone (consumer-push-register passes it among others). Answers how
 *  many pushes went out. */
const offerUnsentReservationPushes = (admin: SupabaseClient, consumerId: string, post: Post, now: Date) =>
  offerUnsentPushes(admin, consumerId, [reservationCatchUp], post, now);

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
    "made",
    "confirmed",
    "counter_offer",
    "declined",
    "unreachable",
    "unresolved",
    "place_cancelled",
    "change_proposed",
  ];
  for (const locale of PUSH_LOCALES) {
    const bodies = new Set<string>();
    for (const outcome of outcomes) {
      const { body, data } = reservationPushMessage("A", outcome, locale);
      assertEquals(data.state, outcome);
      assertEquals(body.includes("_"), false, outcome);
      assertEquals(body.toLowerCase() === outcome, false, outcome);
      assertEquals(body.endsWith("."), true, outcome);
      assertEquals(body === reservationPushMessage("A", "something new", locale).body, false, `${locale} ${outcome}`);
      bodies.add(body);
    }
    assertEquals(bodies.size, outcomes.length, locale);
  }
});

// Genesis L3 point 36 (MESITA-5723): each outcome answers to one switch.
Deno.test("each outcome answers to its switch", () => {
  const table: Record<ReservationOutcome, PushEventType> = {
    made: "reservation_made",
    confirmed: "reservation_finished",
    declined: "reservation_finished",
    unreachable: "reservation_finished",
    unresolved: "reservation_finished",
    place_cancelled: "reservation_finished",
    counter_offer: "reservation_needs_answer",
    change_proposed: "reservation_needs_answer",
  };
  for (const [outcome, type] of Object.entries(table)) assertEquals(reservationEventType(outcome), type, outcome);
  assertEquals(reservationEventType("something new"), "reservation_finished");
});

Deno.test("a new reservation's push says the place is being asked", () => {
  assertEquals(reservationPushMessage("Café Central", "made"), {
    title: "Café Central",
    body: "Is being asked for your table.",
    data: { place_name: "Café Central", state: "made" },
  });
});

/** Expo's 200: one ticket per message, in order. */
const OK = { status: "ok", id: "ticket" };
const GONE = { status: "error", message: "not a registered device", details: { error: "DeviceNotRegistered" } };
const BUSY = { status: "error", message: "slow down", details: { error: "MessageRateExceeded" } };
const answer = (tickets: unknown[]) => ({ ok: true, json: () => Promise.resolve({ data: tickets }) });
const refusal = { ok: false, json: () => Promise.resolve({ errors: [{ code: "API_ERROR" }] }) };

// ── The sender against its tables ───────────────────────────────────────────

const R1 = "00000000-0000-4000-8000-000000000001";
const R2 = "00000000-0000-4000-8000-000000000002";

const N1 = "10000000-0000-4000-8000-000000000001";
const N2 = "10000000-0000-4000-8000-000000000002";

const NOTICE: ReservationNotice & { notificationId: string } = {
  notificationId: N1,
  consumerId: "c1",
  reservationId: R1,
  referenceCode: "12345678",
  outcome: "confirmed",
  placeName: "Café Central",
  placePhotos: [],
};

type Send = { attempts: number; sent_at: string | null; claimed_at: number | null };
type Notification = {
  id: string;
  consumer_id: string;
  kind: string;
  created_at: string;
  payload: Record<string, unknown>;
};
/** A reservations row as the table holds it: the state is the column `status`. */
type Reservation = {
  id: string;
  consumer_id: string;
  status: string;
  reserved_at: string;
  cancelled_by: string | null;
  reported_verdict: string | null;
  /** The booking call's status (reservation_calls, kind `attempt`); no row when absent. */
  attempts_state?: string;
  /** The newest reservation_changes row; none when absent. */
  change?: { status: string; expires_at: string | null };
};
type State = {
  tokens: string[];
  /** consumer_push_tokens.locale, by token; none = null (MESITA-5826). */
  tokenLocales: Record<string, string>;
  /** consumers.locale: the guest's saved language. */
  savedLocale: string | null;
  /** app_config.feature_flags (guest_language). */
  flags: Record<string, unknown>;
  /** consumer_push_sends, by notification_id. */
  sends: Map<string, Send>;
  notifications: Notification[];
  reservations: Map<string, Reservation>;
  /** When true, reading reservations fails. */
  reservationsDown: boolean;
  /** The database's clock, in ms. */
  clock: number;
  /** app_config.notifications_config: the push switches (MESITA-5723). */
  switches: Record<string, unknown>;
  /** Every claim taken (answered true), with the event type and subject it named. */
  claims: { notification: string; eventType: string; subject: string }[];
};

function newState(tokens: string[] = []): State {
  return {
    tokens,
    tokenLocales: {},
    savedLocale: null,
    flags: {},
    sends: new Map(),
    notifications: [],
    reservations: new Map(),
    reservationsDown: false,
    clock: Date.parse("2026-12-04T18:00:00Z"),
    switches: {},
    claims: [],
  };
}

/** consumer_push_tokens, consumer_push_sends, consumer_notifications,
 *  reservations with their calls and changes (read only) and the claim. The claim is
 *  consumer_push_event_claim's rule, in one synchronous step as the database
 *  runs it in one statement (pgTAP pins the SQL itself:
 *  tests/database/consumer_push_event_claim.test.sql and
 *  consumer_push_send_claim_concurrent.test.sql). Any other table throws. */
function fakeAdmin(state: State) {
  const tables: string[] = [];
  const admin = {
    rpc: (fn: string, args: { p_notification_id: string; p_event_type: string; p_subject_id: string }) => {
      if (fn !== "consumer_push_event_claim") throw new Error(`unexpected rpc ${fn}`);
      if (!args.p_notification_id || !args.p_event_type || !args.p_subject_id) {
        throw new Error("the claim names the notification, its event type and its subject");
      }
      const k = args.p_notification_id;
      const taken = () => state.claims.push({ notification: k, eventType: args.p_event_type, subject: args.p_subject_id });
      const row = state.sends.get(k);
      if (!row) {
        state.sends.set(k, { attempts: 1, sent_at: null, claimed_at: state.clock });
        taken();
        return Promise.resolve({ data: true, error: null });
      }
      const free = row.claimed_at === null || row.claimed_at < state.clock - 120_000;
      if (row.sent_at || row.attempts >= 3 || !free) return Promise.resolve({ data: false, error: null });
      taken();
      row.attempts += 1;
      row.claimed_at = state.clock;
      return Promise.resolve({ data: true, error: null });
    },
    from: (table: string) => {
      tables.push(table);
      // readPushSwitches (notifications/policy.ts): the one row.
      if (table === "app_config") {
        return {
          select: (columns: string) => ({
            eq: (column: string, id: number) => ({
              maybeSingle: () => {
                if (column !== "id" || id !== 1) throw new Error("the switches and flags are read from app_config row 1");
                // readFlags (core/flags.ts): guest_language decides the push's language.
                if (columns === "feature_flags") {
                  return Promise.resolve({ data: { feature_flags: state.flags }, error: null });
                }
                if (columns !== "notifications_config") throw new Error(`unexpected app_config columns ${columns}`);
                return Promise.resolve({ data: { notifications_config: state.switches }, error: null });
              },
            }),
          }),
        };
      }
      // The guest's saved language (MESITA-5826).
      if (table === "consumers") {
        return {
          select: (columns: string) => ({
            eq: (column: string, id: string) => ({
              maybeSingle: () => {
                if (columns !== "locale" || column !== "id" || id !== "c1") {
                  throw new Error("the guest's language is read from their own row");
                }
                return Promise.resolve({ data: { locale: state.savedLocale }, error: null });
              },
            }),
          }),
        };
      }
      if (table === "consumer_push_tokens") {
        return {
          select: (columns: string) => ({
            eq: () => {
              if (columns !== "token, locale, app") throw new Error("a device is read with its language");
              return Promise.resolve({
                data: state.tokens.map((token) => ({ token, locale: state.tokenLocales[token] ?? null })),
                error: null,
              });
            },
          }),
          // deleteDeadPushTokens: the guest's rows holding one of these tokens.
          delete: () => ({
            eq: (column: string, value: string) => ({
              in: (inColumn: string, dead: string[]) => {
                if (column !== "consumer_id" || value !== "c1" || inColumn !== "token") {
                  throw new Error("a dead token is dropped for its guest, by its value");
                }
                state.tokens = state.tokens.filter((token) => !dead.includes(token));
                return Promise.resolve({ error: null });
              },
            }),
          }),
        };
      }
      if (table === "reservations") {
        // readTicket (reservation-doc.ts): one row by id, the state asked for
        // as `state:status`. A select that names `state` bare is the retired
        // column and fails, as PostgREST would.
        return {
          select: (columns: string) => ({
            eq: (column: string, id: string) => ({
              maybeSingle: () => {
                if (column !== "id") throw new Error("a reservation is read by its id");
                if (state.reservationsDown || !columns.includes("state:status")) {
                  return Promise.resolve({ data: null, error: { message: "down" } });
                }
                const row = state.reservations.get(id);
                if (!row) return Promise.resolve({ data: null, error: null });
                const { status, attempts_state: _a, change: _c, ...rest } = row;
                return Promise.resolve({ data: { ...rest, state: status }, error: null });
              },
            }),
          }),
        };
      }
      // withLegs (reservation-legs-read.ts): the ticket's calls and changes, by its id.
      if (table === "reservation_calls" || table === "reservation_changes") {
        return {
          select: () => ({
            in: (column: string, ids: string[]) => {
              if (column !== "reservation_id") throw new Error("a ticket's legs are read by its id");
              if (state.reservationsDown) return Promise.resolve({ data: null, error: { message: "down" } });
              const rows = ids.map((id) => state.reservations.get(id)).filter((row) => row !== undefined);
              const at = new Date(state.clock).toISOString();
              const data = table === "reservation_calls"
                ? rows.filter((row) => row.attempts_state).map((row) => ({
                  reservation_id: row.id,
                  kind: "attempt",
                  status: row.attempts_state,
                  updated_at: at,
                }))
                : rows.filter((row) => row.change).map((row) => ({
                  id: `c-${row.id}`,
                  reservation_id: row.id,
                  status: row.change!.status,
                  expires_at: row.change!.expires_at,
                  proposed_at: at,
                }));
              return Promise.resolve({ data, error: null });
            },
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
          return {
            eq: (column: string, value: string) => {
              if (column !== "notification_id") throw new Error("a send is written down by its notification");
              const row = state.sends.get(value);
              if (row && "sent_at" in patch) row.sent_at = patch.sent_at ?? null;
              if (row && "claimed_at" in patch) row.claimed_at = null;
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;
  return { admin, tables };
}

/** Expo up (every token gets an ok ticket) or down (the request is refused). */
function poster(ok: boolean) {
  return ticketPoster(ok ? () => OK : null);
}

/** Expo answering 200 with the ticket `ticketFor` gives each token; null
 *  refuses the request. */
function ticketPoster(ticketFor: ((token: string) => unknown) | null) {
  const bodies: string[] = [];
  const post: Post = (_url, init) => {
    bodies.push(init.body);
    if (!ticketFor) return Promise.resolve(refusal);
    const tokens = (JSON.parse(init.body) as { to: string }[]).map((message) => message.to);
    return Promise.resolve(answer(tokens.map(ticketFor)));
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
    return answer([OK]);
  };
  return { post, bodies, release };
}

/** The reservation as it is now. By default a table two days ahead. */
function reserved(state: State, reservationId: string, patch: Partial<Reservation> = {}) {
  state.reservations.set(reservationId, {
    id: reservationId,
    consumer_id: "c1",
    status: "confirmed",
    reserved_at: new Date(state.clock + 48 * 3_600_000).toISOString(),
    cancelled_by: null,
    reported_verdict: null,
    ...patch,
  });
}

/** A reservation whose counter-offer still waits for the guest's pick
 *  (reservation-negotiation.ts OPEN_OFFER_MATCH). */
const OFFER_WAITS = { status: "pending", attempts_state: "answered", reported_verdict: "counter_offer" } as const;

/** A confirmed table whose proposed change the guest can still answer, until
 *  `hours` from the clock (reservation-change.ts changeIsOpen). */
function changeWaits(state: State, hours = 6): Partial<Reservation> {
  return {
    status: "confirmed",
    change: { status: "proposed", expires_at: new Date(state.clock + hours * 3_600_000).toISOString() },
  };
}

/** The Me › Notifications row an outcome wrote, `hoursAgo` before the clock,
 *  about a table that still stands unless the test says otherwise. */
function notified(
  state: State,
  reservationId: string,
  outcome: string,
  hoursAgo: number,
  placeName = "Café Central",
  id = `20000000-0000-4000-8000-${String(state.notifications.length + 1).padStart(12, "0")}`,
) {
  state.notifications.push({
    id,
    consumer_id: "c1",
    kind: "reservation",
    created_at: new Date(state.clock - hoursAgo * 3_600_000).toISOString(),
    payload: { reservation_id: reservationId, outcome, place_name: placeName },
  });
  if (!state.reservations.has(reservationId)) reserved(state, reservationId);
  return id;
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
  const send = state.sends.get(N1);
  assertEquals(send?.attempts, 1);
  assertEquals(typeof send?.sent_at, "string");
});

// Genesis L2 point 19 (MESITA-5826): the saved language, else the phone's, else English.
Deno.test("send: a confirmed table reads in the saved language, else the phone's, else English", async () => {
  const sent = async (setup: (state: State) => void) => {
    const state = newState(["ExponentPushToken[x]"]);
    state.flags = { guest_language: true };
    setup(state);
    const { admin } = fakeAdmin(state);
    const { post, bodies } = poster(true);
    await sendReservationPush(admin, NOTICE, post);
    return JSON.parse(bodies[0])[0] as { title: string; body: string };
  };
  // Saved es-MX wins over an English phone.
  const spanish = await sent((state) => {
    state.savedLocale = "es-MX";
    state.tokenLocales["ExponentPushToken[x]"] = "en";
  });
  assertEquals([spanish.title, spanish.body], ["Café Central", "Confirmó tu mesa."]);
  const device = await sent((state) => (state.tokenLocales["ExponentPushToken[x]"] = "es-MX"));
  assertEquals(device.body, "Confirmó tu mesa.");
  // Portuguese left in MESITA-7237: a row that still says it reads English.
  const portuguese = await sent((state) => (state.savedLocale = "pt-BR"));
  assertEquals(portuguese.body, "Confirmed your table.");
  const english = await sent(() => {});
  assertEquals([english.title, english.body], ["Café Central", "Confirmed your table."]);
  // The flag off: English, whatever was saved, as the app reads.
  const off = await sent((state) => {
    state.flags = {};
    state.savedLocale = "es-MX";
  });
  assertEquals(off.body, "Confirmed your table.");
});

Deno.test("send: two devices in different languages and no saved choice each get their own", async () => {
  const state = newState(["ExponentPushToken[es]", "ExponentPushToken[en]"]);
  state.flags = { guest_language: true };
  state.tokenLocales = { "ExponentPushToken[es]": "es-MX", "ExponentPushToken[en]": "en" };
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(bodies.length, 1);
  assertEquals(
    (JSON.parse(bodies[0]) as { to: string; body: string }[]).map((m) => [m.to, m.body]),
    [["ExponentPushToken[es]", "Confirmó tu mesa."], ["ExponentPushToken[en]", "Confirmed your table."]],
  );
  assertEquals(state.sends.get(N1)?.attempts, 1);
});

Deno.test("catch-up: a device that registers in Spanish is caught up in Spanish", async () => {
  const state = newState(["ExponentPushToken[es]"]);
  state.flags = { guest_language: true };
  state.tokenLocales = { "ExponentPushToken[es]": "es-MX" };
  const { admin } = fakeAdmin(state);
  notified(state, R1, "counter_offer", 1, "", "20000000-0000-4000-8000-000000000001");
  reserved(state, R1, OFFER_WAITS);
  const { post, bodies } = poster(true);
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  const [message] = JSON.parse(bodies[0]) as { title: string; body: string }[];
  assertEquals([message.title, message.body], ["Mesita", "El lugar te ofreció otro horario."]);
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
  assertEquals(state.sends.get(N1), { attempts: 3, sent_at: null, claimed_at: null });
  // Three sends, each three requests of the same body; the fourth and fifth never reach Expo.
  assertEquals(bodies.length, 9);
});

// A lost notification is data loss (MESITA-5638).
Deno.test("send: a 200 whose tickets are all errors is not recorded as sent and uses the tries of a refused send", async () => {
  const state = newState(["ExponentPushToken[x]", "ExponentPushToken[y]"]);
  const { admin } = fakeAdmin(state);
  const busy = ticketPoster(() => BUSY);
  await sendReservationPush(admin, NOTICE, busy.post);
  // The claim is given back and the try is counted, as when Expo refuses the request.
  assertEquals(state.sends.get(N1), { attempts: 1, sent_at: null, claimed_at: null });
  assertEquals(busy.bodies.length, 1);
  assertEquals(state.tokens.length, 2, "a ticket error that is not DeviceNotRegistered drops no token");

  for (let i = 0; i < 4; i++) await sendReservationPush(admin, NOTICE, busy.post);
  assertEquals(state.sends.get(N1), { attempts: 3, sent_at: null, claimed_at: null });
  assertEquals(busy.bodies.length, 3);
});

Deno.test("send: a DeviceNotRegistered ticket removes that token, and only that one", async () => {
  const state = newState(["ExponentPushToken[dead]", "ExponentPushToken[live]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = ticketPoster((token) => (token === "ExponentPushToken[dead]" ? GONE : OK));
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(state.tokens, ["ExponentPushToken[live]"]);
  // The live device got it: the row is closed.
  assertEquals(typeof state.sends.get(N1)?.sent_at, "string");
  assertEquals(bodies.length, 1);
});

Deno.test("send: an outcome offered only to a dead token is still owed, and reaches the device that registers next", async () => {
  const state = newState(["ExponentPushToken[dead]"]);
  const { admin } = fakeAdmin(state);
  const expo = ticketPoster((token) => (token === "ExponentPushToken[dead]" ? GONE : OK));
  notified(state, R1, "confirmed", 1, "Café Central", N1);
  await sendReservationPush(admin, NOTICE, expo.post);
  assertEquals(state.tokens, []);
  assertEquals(state.sends.get(N1), { attempts: 1, sent_at: null, claimed_at: null });

  // No device: registering nothing uses up no try.
  assertEquals(await offerUnsentReservationPushes(admin, "c1", expo.post, new Date(state.clock)), 0);
  assertEquals(state.sends.get(N1)?.attempts, 1);

  state.tokens = ["ExponentPushToken[new]"];
  assertEquals(await offerUnsentReservationPushes(admin, "c1", expo.post, new Date(state.clock)), 1);
  assertEquals(JSON.parse(expo.bodies[1])[0].to, "ExponentPushToken[new]");
  assertEquals(state.sends.get(N1)?.attempts, 2);
  assertEquals(typeof state.sends.get(N1)?.sent_at, "string");
});

// One push per notification row (MESITA-5638).
Deno.test("send: a second counter-offer on the same reservation is its own push, each sent once", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  const first = { ...NOTICE, outcome: "counter_offer" as const, notificationId: N1 };
  const second = { ...NOTICE, outcome: "counter_offer" as const, notificationId: N2 };
  await sendReservationPush(admin, first, post);
  await sendReservationPush(admin, second, post);
  assertEquals(states(bodies), ["counter_offer", "counter_offer"]);
  // Each again: nothing more.
  await sendReservationPush(admin, first, post);
  await sendReservationPush(admin, second, post);
  assertEquals(bodies.length, 2);
  assertEquals([...state.sends.keys()], [N1, N2]);
});

Deno.test("send: a sent outcome is not sent twice", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  await sendReservationPush(admin, NOTICE, post);
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(bodies.length, 1);
  assertEquals(state.sends.get(N1)?.attempts, 1);
});

Deno.test("send: two callers at once for one notification deliver one push", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies, release } = slowPoster();
  // Both are in flight before Expo has answered either.
  const both = Promise.all([sendReservationPush(admin, NOTICE, post), sendReservationPush(admin, NOTICE, post)]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  release();
  await both;
  assertEquals(bodies.length, 1);
  const send = state.sends.get(N1);
  assertEquals(send?.attempts, 1, "the caller that sent nothing used up no try");
  assertEquals(typeof send?.sent_at, "string");
});

Deno.test("send: a claim that cannot be taken, or errors, sends nothing", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  // Another sender holds the outcome right now.
  state.sends.set(N1, { attempts: 1, sent_at: null, claimed_at: state.clock });
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(bodies.length, 0);

  // The claim function is not there yet (the function deployed before its migration).
  const broken = {
    ...admin,
    rpc: () => Promise.resolve({ data: null, error: { message: "PGRST202" } }),
  } as unknown as SupabaseClient;
  await sendReservationPush(broken, { ...NOTICE, notificationId: N2, reservationId: R2 }, post);
  assertEquals(bodies.length, 0);
});

// ── A device registers after the outcome ────────────────────────────────────

Deno.test("catch-up: an outcome with no device is pushed once when a device registers", async () => {
  const state = newState();
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);

  // The outcome: the row is written, there is no device, nothing is sent or counted.
  notified(state, R1, "confirmed", 3, "Café Central", N1);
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
  assertEquals(state.sends.get(N1)?.attempts, 1);
});

Deno.test("catch-up: an outcome that reached one device is not sent again when a second registers", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "confirmed", 1, "Café Central", N1);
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
  const confirmed = notified(state, R1, "confirmed", 2);
  const declined = notified(state, R2, "declined", 4);
  notified(state, "00000000-0000-4000-8000-000000000003", "unreachable", OFFER_WINDOW_HOURS + 1);
  // Rows this sender cannot use: another guest's, another kind, no reservation, no id.
  const at = new Date(state.clock).toISOString();
  const id = "30000000-0000-4000-8000-000000000001";
  state.notifications.push(
    { id, consumer_id: "c2", kind: "reservation", created_at: at, payload: { reservation_id: R2, outcome: "confirmed" } },
    { id, consumer_id: "c1", kind: "credit_ready", created_at: at, payload: { reservation_id: R2, outcome: "confirmed" } },
    { id, consumer_id: "c1", kind: "reservation", created_at: at, payload: { outcome: "confirmed" } },
    { id: "", consumer_id: "c1", kind: "reservation", created_at: at, payload: { reservation_id: R2, outcome: "confirmed" } },
  );

  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 2);
  assertEquals(states(bodies), ["declined", "confirmed"]);
  assertEquals([...state.sends.keys()].sort(), [confirmed, declined].sort());
});

// One push per notification row (MESITA-5638): the newest row of a
// reservation is offered even when an older row with the same outcome was
// sent, and the older one is not pushed again.
Deno.test("catch-up: a second counter-offer is pushed once; the first, already sent, is not pushed again", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "counter_offer", 6, "Café Central", N1);
  reserved(state, R1, OFFER_WAITS);
  await sendReservationPush(admin, { ...NOTICE, outcome: "counter_offer" }, post);
  assertEquals(bodies.length, 1);

  // The place offers again while the guest has no device.
  state.tokens = [];
  notified(state, R1, "counter_offer", 1, "Café Central", N2);
  await sendReservationPush(admin, { ...NOTICE, outcome: "counter_offer", notificationId: N2 }, post);
  assertEquals(bodies.length, 1);

  state.tokens = ["ExponentPushToken[y]"];
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  assertEquals(states(bodies), ["counter_offer", "counter_offer"]);
  assertEquals(state.sends.get(N1)?.attempts, 1);
  assertEquals(state.sends.get(N2)?.attempts, 1);
});

// A false notification about a table (MESITA-5638): the catch-up reads the
// reservation as it is now, not only what the notification row said then.
Deno.test("catch-up: a table the guest cancelled since, or whose time has passed, is not pushed", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin, tables } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  const R3 = "00000000-0000-4000-8000-000000000003";
  const R4 = "00000000-0000-4000-8000-000000000004";
  const R5 = "00000000-0000-4000-8000-000000000005";
  // Confirmed, then the guest cancelled: a guest's own cancel writes no row.
  notified(state, R1, "confirmed", 5, "Cancelled by the guest");
  reserved(state, R1, { status: "cancelled", cancelled_by: "consumer" });
  // Confirmed for an hour ago.
  notified(state, R2, "confirmed", 4, "Already over");
  reserved(state, R2, { reserved_at: new Date(state.clock - 3_600_000).toISOString() });
  // Confirmed for this very minute: its time has come.
  notified(state, R3, "counter_offer", 3, "Right now");
  reserved(state, R3, { ...OFFER_WAITS, reserved_at: new Date(state.clock).toISOString() });
  // The reservation is gone.
  notified(state, R4, "confirmed", 2, "Deleted");
  state.reservations.delete(R4);
  // Another guest's reservation under this guest's notification.
  notified(state, R5, "confirmed", 1, "Not theirs");
  reserved(state, R5, { consumer_id: "c2" });

  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  assertEquals(bodies.length, 0);
  assertEquals(state.sends.size, 0, "a skipped table uses up no try");
  assertEquals(tables.includes("reservations"), true);
});

// An offer the guest already answered (MESITA-5853). Answering in the app
// writes no notification row, so the offer's row stays the newest one of its
// reservation: the reservation itself says whether it still waits.
Deno.test("catch-up: a counter-offer is pushed while it waits for the guest, and not once they answered it", async () => {
  const state = newState();
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  const R3 = "00000000-0000-4000-8000-000000000003";
  const R4 = "00000000-0000-4000-8000-000000000004";
  const R5 = "00000000-0000-4000-8000-000000000005";
  // Still waiting for the guest's pick.
  notified(state, R1, "counter_offer", 5, "Waiting");
  reserved(state, R1, OFFER_WAITS);
  // The guest took one of the offered times: confirmed on the spot.
  notified(state, R2, "counter_offer", 4, "Taken");
  reserved(state, R2, { status: "confirmed", attempts_state: "answered", reported_verdict: "counter_offer" });
  // The guest asked for another time: the place is being called again.
  notified(state, R3, "counter_offer", 3, "Another round");
  reserved(state, R3, { status: "pending", attempts_state: "scheduled", reported_verdict: null });
  // The guest refused: the ticket ended.
  notified(state, R4, "counter_offer", 2, "Refused");
  reserved(state, R4, { status: "declined", attempts_state: "answered", reported_verdict: "counter_offer" });
  // No booking call row at all: nothing says the offer is open.
  notified(state, R5, "counter_offer", 1, "No call");
  reserved(state, R5, { status: "pending", reported_verdict: "counter_offer" });

  // The device registers after the answers.
  state.tokens = ["ExponentPushToken[x]"];
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(bodies.map((body) => JSON.parse(body)[0].title), ["Waiting"]);
  assertEquals(state.sends.size, 1, "an answered offer uses up no try");
  // Once, as today.
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  assertEquals(bodies.length, 1);
});

Deno.test("catch-up: a proposed change is pushed while the guest can answer it, and not once answered or expired", async () => {
  const state = newState();
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  const R3 = "00000000-0000-4000-8000-000000000003";
  const R4 = "00000000-0000-4000-8000-000000000004";
  const R5 = "00000000-0000-4000-8000-000000000005";
  notified(state, R1, "change_proposed", 5, "Waiting");
  reserved(state, R1, changeWaits(state));
  notified(state, R2, "change_proposed", 4, "Accepted");
  reserved(state, R2, { change: { status: "accepted", expires_at: new Date(state.clock + 3_600_000).toISOString() } });
  notified(state, R3, "change_proposed", 3, "Declined");
  reserved(state, R3, { change: { status: "declined", expires_at: new Date(state.clock + 3_600_000).toISOString() } });
  // Nobody answered in time; the sweep has not marked it yet.
  notified(state, R4, "change_proposed", 2, "Too late");
  reserved(state, R4, changeWaits(state, 0));
  // No change row at all.
  notified(state, R5, "change_proposed", 1, "No change");

  state.tokens = ["ExponentPushToken[x]"];
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(bodies.map((body) => JSON.parse(body)[0].title), ["Waiting"]);
  assertEquals(state.sends.size, 1);
});

Deno.test("catch-up: an answered offer does not take the place of news that is still true, and a finished outcome is caught up once", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  // The newest OFFER_MAX are counter-offers the guest answered; older outcomes are finished ones.
  for (let i = 0; i < OFFER_MAX; i++) {
    const id = `00000000-0000-4000-8000-0000000003${String(i).padStart(2, "0")}`;
    notified(state, id, "counter_offer", i + 1, `Answered ${i}`);
  }
  notified(state, R1, "confirmed", 10, "Confirmed");
  notified(state, R2, "declined", 11, "Declined");
  reserved(state, R2, { status: "declined" });
  const R3 = "00000000-0000-4000-8000-000000000003";
  notified(state, R3, "unresolved", 12, "Expired");
  reserved(state, R3, { status: "expired" });
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 3);
  assertEquals(bodies.map((body) => JSON.parse(body)[0].title), ["Expired", "Declined", "Confirmed"]);
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
});

Deno.test("catch-up: when an offer's calls cannot be read, it is not pushed and no try is used", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "counter_offer", 1);
  reserved(state, R1, OFFER_WAITS);
  const down = {
    ...admin,
    from: (table: string) =>
      table === "reservation_calls"
        ? { select: () => ({ in: () => Promise.resolve({ data: null, error: { message: "down" } }) }) }
        : admin.from(table),
  } as unknown as SupabaseClient;
  assertEquals(await offerUnsentReservationPushes(down, "c1", post, new Date(state.clock)), 0);
  assertEquals([bodies.length, state.sends.size], [0, 0]);
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
});

Deno.test("catch-up: a table that still stands is pushed beside one that does not", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "confirmed", 3, "Cancelled");
  reserved(state, R1, { status: "cancelled", cancelled_by: "consumer" });
  notified(state, R2, "confirmed", 2, "Standing");
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(bodies.map((body) => JSON.parse(body)[0].title), ["Standing"]);
});

Deno.test("catch-up: the place cancelling a coming table is news that is still true; after the guest's own cancel, or the table's time, it is not", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  const R3 = "00000000-0000-4000-8000-000000000003";
  notified(state, R1, "place_cancelled", 3, "The place cancelled");
  reserved(state, R1, { status: "cancelled", cancelled_by: "business" });
  notified(state, R2, "place_cancelled", 2, "The guest cancelled");
  reserved(state, R2, { status: "cancelled", cancelled_by: "consumer" });
  notified(state, R3, "place_cancelled", 1, "Already over");
  reserved(state, R3, {
    status: "cancelled",
    cancelled_by: "business",
    reserved_at: new Date(state.clock - 60_000).toISOString(),
  });
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(bodies.map((body) => JSON.parse(body)[0].title), ["The place cancelled"]);
});

Deno.test("catch-up: when the reservations cannot be read, nothing is pushed and no try is used", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "confirmed", 1);
  state.reservationsDown = true;
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  assertEquals([bodies.length, state.sends.size], [0, 0]);
  // Read again: it arrives.
  state.reservationsDown = false;
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
});

Deno.test("catch-up: a table that no longer stands does not take the place of one that does", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  // The newest OFFER_MAX are all cancelled by the guest; two older ones stand.
  for (let i = 0; i < OFFER_MAX + 2; i++) {
    const id = `00000000-0000-4000-8000-0000000002${String(i).padStart(2, "0")}`;
    notified(state, id, "confirmed", i + 1, `P${i}`);
    if (i < OFFER_MAX) reserved(state, id, { status: "cancelled", cancelled_by: "consumer" });
  }
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 2);
  assertEquals(bodies.map((body) => JSON.parse(body)[0].title), [`P${OFFER_MAX + 1}`, `P${OFFER_MAX}`]);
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
  notified(state, R1, "confirmed", 1, "Café Central", N1);
  await sendReservationPush(admin, NOTICE, dead.post);
  for (let i = 0; i < 4; i++) await offerUnsentReservationPushes(admin, "c1", dead.post, new Date(state.clock));
  assertEquals(state.sends.get(N1), { attempts: 3, sent_at: null, claimed_at: null });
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
  notified(state, R1, "confirmed", 0, "Café Central", N1);
  const outcome = sendReservationPush(admin, NOTICE, post);
  const registered = offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock));
  await new Promise((resolve) => setTimeout(resolve, 0));
  release();
  await outcome;
  assertEquals(await registered, 0);
  assertEquals(bodies.length, 1);
  assertEquals(state.sends.get(N1)?.attempts, 1);
});

Deno.test("catch-up: a sender that died holding the claim loses it after two minutes", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  notified(state, R1, "confirmed", 0, "Café Central", N1);
  state.sends.set(N1, { attempts: 1, sent_at: null, claimed_at: state.clock });

  state.clock += 119_000;
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  state.clock += 2_000;
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(bodies.length, 1);
  assertEquals(state.sends.get(N1)?.attempts, 2);
});

// ── The switches (MESITA-5723) ──────────────────────────────────────────────

Deno.test("switch: an outcome whose switch is off sends nothing and takes no try; on, it is sent once", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin, tables } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  state.switches = { reservation_finished: false };
  for (let i = 0; i < 3; i++) await sendReservationPush(admin, NOTICE, post);
  assertEquals([bodies.length, state.sends.size], [0, 0]);
  assertEquals(tables.includes("consumer_push_tokens"), false, "an off switch reads no device");

  // Switched on: the same row is pushed, once.
  state.switches = { reservation_finished: true };
  await sendReservationPush(admin, NOTICE, post);
  await sendReservationPush(admin, NOTICE, post);
  assertEquals(states(bodies), ["confirmed"]);
  assertEquals(state.claims, [{ notification: N1, eventType: "reservation_finished", subject: R1 }]);
});

Deno.test("switch: a new reservation sends one made push when its switch is on, none when it is off", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  const made = { ...NOTICE, outcome: "made" as const };
  await sendReservationPush(admin, made, post);
  await sendReservationPush(admin, made, post);
  assertEquals(states(bodies), ["made"]);
  assertEquals(state.claims.map((claim) => claim.eventType), ["reservation_made"]);

  state.switches = { reservation_made: false };
  await sendReservationPush(admin, { ...made, notificationId: N2, reservationId: R2 }, post);
  assertEquals(bodies.length, 1);
  assertEquals(state.sends.has(N2), false);
});

Deno.test("switch: one switch off leaves the others on", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  state.switches = { reservation_finished: false };
  await sendReservationPush(admin, { ...NOTICE, outcome: "counter_offer" }, post);
  await sendReservationPush(admin, { ...NOTICE, outcome: "declined", notificationId: N2 }, post);
  assertEquals(states(bodies), ["counter_offer"]);
});

Deno.test("catch-up: a row whose switch is off is skipped, uses no try, and does not take the place of one that is on", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  state.switches = { reservation_finished: false };
  // The newest OFFER_MAX are confirmed tables (finished: off); an older offer still waits (on).
  for (let i = 0; i < OFFER_MAX; i++) {
    notified(state, `00000000-0000-4000-8000-0000000004${String(i).padStart(2, "0")}`, "confirmed", i + 1, `Off ${i}`);
  }
  notified(state, R1, "counter_offer", 10, "Waiting");
  reserved(state, R1, OFFER_WAITS);
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 1);
  assertEquals(bodies.map((body) => JSON.parse(body)[0].title), ["Waiting"]);
  assertEquals(state.sends.size, 1);

  // Switched on, the confirmed tables arrive with the next registration, once.
  state.switches = {};
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), OFFER_MAX);
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
});

Deno.test("catch-up: a reservation confirmed after its offer, with finished off, is not pushed as the old offer", async () => {
  const state = newState(["ExponentPushToken[x]"]);
  const { admin } = fakeAdmin(state);
  const { post, bodies } = poster(true);
  state.switches = { reservation_finished: false };
  notified(state, R1, "counter_offer", 3);
  notified(state, R1, "confirmed", 1);
  assertEquals(await offerUnsentReservationPushes(admin, "c1", post, new Date(state.clock)), 0);
  assertEquals([bodies.length, state.sends.size], [0, 0]);
});
