// The chat's tools (MESITA-7163): what could go wrong for real is a table
// proposed that no door would take, a table that is not the guest's, and a
// private fact reaching the model.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type ChatPlaceRow, type ChatTicket, type ChatToolDeps, newToolState, runChatTool } from "./chat-tools.ts";

const PLACE = "0b6f1c2e-7a3d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER = "1b6f1c2e-7a3d-4e5f-8a9b-0c1d2e3f4a5b";
const TICKET = "2b6f1c2e-7a3d-4e5f-8a9b-0c1d2e3f4a5b";
const day = [{ open: "13:00", close: "23:00" }];

const row = (over: Partial<ChatPlaceRow> = {}): ChatPlaceRow => ({
  id: PLACE,
  name: "Casa Uno",
  address: "Centro",
  lat: 25.67,
  lng: -100.31,
  timezone: "America/Monterrey",
  hours: { sunday: day, monday: day, tuesday: day, wednesday: day, thursday: day, friday: day, saturday: day },
  phone: "+528100000001",
  reservation_target: "+528199999999",
  reservations_enabled: true,
  state: "active",
  closed_at: null,
  content_state: "ready",
  family_keys: ["drinks"],
  ...over,
});

const ticket: ChatTicket = {
  id: TICKET,
  reserved_at: "2026-12-18T02:00:00.000Z",
  party_size: 2,
  ticket_status: "confirmed",
  place: { id: PLACE, name: "Casa Uno", timezone: "America/Monterrey" },
};

function setup(over: Partial<ChatToolDeps> = {}) {
  const state = newToolState();
  const deps: ChatToolDeps = {
    // Wednesday 12:00 in Monterrey.
    now: () => new Date("2026-12-16T18:00:00Z"),
    anchor: null,
    guestName: { first: "Ana", last: "Ruiz" },
    limit: 5,
    search: () => Promise.resolve([PLACE]),
    findArea: () => Promise.resolve(null),
    readPlaces: (ids) => Promise.resolve([row()].filter((r) => ids.includes(r.id))),
    readTickets: () => Promise.resolve([]),
    ...over,
  };
  const run = (name: string, args: Record<string, unknown>) => runChatTool(deps, state, name, args) as Promise<Record<string, unknown>>;
  return { state, run };
}

const book = { place_id: PLACE, date: "2026-12-17", time: "20:00", party_size: 4, first_name: null, last_name: null, notes: null };

Deno.test("a table is proposed on the place's clock, under the guest's own name", async () => {
  const { state, run } = setup();
  assert((await run("propose_reservation", book)).proposed);
  assertEquals(state.proposal, {
    kind: "book",
    place_id: PLACE,
    place_name: "Casa Uno",
    timezone: "America/Monterrey",
    reserved_at: "2026-12-18T02:00:00.000Z",
    party_size: 4,
    first_name: "Ana",
    last_name: "Ruiz",
    notes: null,
  });
});

Deno.test("no card for a table the door would refuse", async () => {
  const bad: [Record<string, unknown>, Partial<ChatToolDeps>][] = [
    [{ date: "2026-12-15" }, {}],
    [{ time: "22:30" }, {}],
    [{ time: "09:00" }, {}],
    [{ date: "2027-03-01" }, {}],
    [{ time: "8 PM" }, {}],
    [{ party_size: 11 }, {}],
    [{ party_size: 0 }, {}],
    [{ place_id: OTHER }, {}],
    [{ place_id: "casa-uno" }, {}],
    [{}, { guestName: { first: "Ana", last: "" } }],
    [{}, { readPlaces: () => Promise.resolve([row({ reservations_enabled: false })]) }],
    [{}, { readPlaces: () => Promise.resolve([row({ state: "paused" })]) }],
    [{}, { readPlaces: () => Promise.resolve([row({ phone: null, reservation_target: null })]) }],
    [{}, { readTickets: () => Promise.resolve([ticket]) }],
    [{}, { readTickets: () => Promise.reject(new Error("down")) }],
  ];
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const [args, deps] of bad) {
      const { state, run } = setup(deps);
      const out = await run("propose_reservation", { ...book, ...args });
      assert(typeof out.error === "string", JSON.stringify(args));
      assertEquals(state.proposal, null, JSON.stringify(args));
    }
  } finally {
    console.error = quiet;
  }
});

Deno.test("only the guest's own table can be changed or cancelled", async () => {
  const none = setup();
  assert((await none.run("propose_cancel", { reservation_id: TICKET })).error);
  assert((await none.run("propose_change", { reservation_id: TICKET, date: null, time: "21:00", party_size: null })).error);
  assertEquals(none.state.proposal, null);

  // A read that answered with another ticket is not the one asked for.
  const wrong = setup({ readTickets: () => Promise.resolve([ticket]) });
  assert((await wrong.run("propose_cancel", { reservation_id: OTHER })).error);
  assertEquals(wrong.state.proposal, null);

  const own = setup({ readTickets: () => Promise.resolve([ticket]) });
  await own.run("propose_change", { reservation_id: TICKET, date: null, time: "21:00", party_size: null });
  assertEquals(own.state.proposal, {
    kind: "change",
    reservation_id: TICKET,
    place_id: PLACE,
    place_name: "Casa Uno",
    timezone: "America/Monterrey",
    reserved_at: "2026-12-18T03:00:00.000Z",
    party_size: 2,
  });
  await own.run("propose_cancel", { reservation_id: TICKET });
  assertEquals(own.state.proposal?.kind, "cancel");
});

Deno.test("the number Mesita dials never reaches the model", async () => {
  const { run } = setup({ readTickets: () => Promise.resolve([{ ...ticket, consumer_phone: "+528177777777" }]) });
  const seen = JSON.stringify([
    await run("read_place", { place_id: PLACE }),
    await run("search_places", { query: "bar", families: [], latitude: null, longitude: null }),
    await run("my_reservations", { scope: "upcoming" }),
  ]);
  assert(seen.includes("+528100000001"));
  assertEquals(seen.includes("+528199999999"), false);
  assertEquals(seen.includes("+528177777777"), false);
});

Deno.test("a named area keeps only the places near it", async () => {
  const { run } = setup();
  const near = await run("search_places", { query: "bar", families: [], latitude: 25.65, longitude: -100.29 });
  assertEquals((near.places as unknown[]).length, 1);
  const far = await run("search_places", { query: "bar", families: [], latitude: 19.43, longitude: -99.13 });
  assertEquals(far.places, []);
});

Deno.test("a visitor with no account reaches no reservation, whatever the model asks", async () => {
  let reads = 0;
  const { state, run } = setup({ visitor: true, readTickets: () => (reads++, Promise.resolve([ticket])) });
  for (const [name, args] of [["my_reservations", { scope: "upcoming" }], ["propose_reservation", book], ["propose_cancel", { reservation_id: TICKET }]] as const) {
    assertEquals(await run(name, args), { error: "There is no such tool." });
  }
  assertEquals([reads, state.proposal], [0, null]);
  assert((await run("read_place", { place_id: PLACE })).name);
});
