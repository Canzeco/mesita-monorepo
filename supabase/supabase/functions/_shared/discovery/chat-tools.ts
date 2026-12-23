// THE CHAT'S TOOLS (MESITA-7163): everything the model can do for a guest, and
// nothing else. Seven read; three PROPOSE.
//
//   find_place · search_places · find_area · read_place · check_time
//   my_reservations
//   propose_reservation · propose_change · propose_cancel
//
// NO TOOL WRITES. A proposal is checked here against the same rules the doors
// use and handed to the app as a card; the guest's tap on it calls
// consumer-reservation-create, -update or -cancel, which check everything
// again. So the model can never book, move or cancel a table by itself.
//
// What the model may see is what `placeFacts` and `ticketFacts` return: never
// the number Mesita dials (`reservation_target`), a score, a sale, a payment
// or another guest's table. Every source comes in through `ChatToolDeps`
// (wired in memo-ask.ts), already limited to guest-visible places and to this
// guest's own tickets.

import { CATALOG_FAMILIES, CATALOG_FAMILY_SLUGS } from "../places/catalog-families.ts";
import { isPlaceProfileReady } from "../places/place-state.ts";
import { isOpenAt, localClock, placeZone, zonedInstant, zoneDay, zoneTime } from "../core/local-time.ts";
import { haversineKm } from "../core/geo.ts";
import { errorMessage } from "../core/errors.ts";
import { isListed, isReservable } from "../reservations/place-reservable.ts";
import { LAST_TABLE_MINUTES, slotInHours } from "../reservations/reservation-hours.ts";
import { bookingHorizonDay, isBeyondBookingHorizon } from "../reservations/reservation-bounds.ts";
import { type ChatIntent, parseChatIntent } from "./chat-agent.ts";
import type { ChatArea } from "./name-chat-lookup.ts";
import type { ChatToolSpec } from "./memo-openai-turn.ts";

export type Point = { lat: number; lng: number };

/** A place row as readPlaces returns CHAT_PLACE_COLUMNS. */
export type ChatPlaceRow = Record<string, unknown> & { id: string };

/** The columns the tools read. `reservation_target` decides whether a table
 *  can be asked for and is never shown to the model. */
export const CHAT_PLACE_COLUMNS =
  "id, slug, name, address, lat, lng, timezone, hours, phone, family_keys, category_label, google_review_count, description, profile_photo, content_state, state, closed_at, reservations_enabled, reservation_target";

/** One of the guest's tickets, as listGuestReservations answers it. */
export type ChatTicket = Record<string, unknown> & { id: string };

type ChatProposal =
  | {
    kind: "book";
    place_id: string;
    place_name: string;
    timezone: string;
    reserved_at: string;
    party_size: number;
    first_name: string;
    last_name: string;
    notes: string | null;
  }
  | {
    kind: "change";
    reservation_id: string;
    place_id: string;
    place_name: string;
    timezone: string;
    reserved_at: string;
    party_size: number;
  }
  | {
    kind: "cancel";
    reservation_id: string;
    place_id: string;
    place_name: string;
    timezone: string;
    reserved_at: string;
    party_size: number;
  };

export type ChatToolDeps = {
  now: () => Date;
  /** No account (the guest web): only VISITOR_TOOLS run. */
  visitor?: boolean;
  /** Reservations is off (MESITA-7724): no new table is proposed; a table
   *  already booked is still changed or cancelled. */
  bookingOff?: boolean;
  /** The guest's own point, when they shared it; a visitor's map centre. */
  anchor: Point | null;
  guestName: { first: string; last: string };
  /** Places to hand the model at most (Admin › Deep). */
  limit: number;
  /** The pipelines over one intent, around a point: place ids, best first. */
  search: (query: string, intent: ChatIntent, center: Point | null, limit: number) => Promise<string[]>;
  findArea: (text: string) => Promise<ChatArea | null>;
  /** Guest-visible places only, in any order. */
  readPlaces: (ids: string[]) => Promise<ChatPlaceRow[]>;
  /** This guest's own tickets only; `id` narrows to one. */
  readTickets: (scope: "upcoming" | "past", id?: string) => Promise<ChatTicket[]>;
};

/** What a turn leaves behind for the app. */
export type ChatToolState = { places: Map<string, ChatPlaceRow>; proposal: ChatProposal | null; googleCalls: number };

export const newToolState = (): ChatToolState => ({ places: new Map(), proposal: null, googleCalls: 0 });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPlaceId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** How far from a named area a place may be and still be "near" it. */
const NEAR_AREA_KM = 5;
/** Billed Google searches one turn may make. */
const GOOGLE_CALLS_MAX = 4;
/** The largest table (readCreateInput and readRescheduleInput hold the same). */
const MAX_PARTY = 10;
const ABOUT_MAX = 400;
const NOTES_MAX = 300;

const text = (v: unknown, max = 200): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const FAMILY_LABEL = new Map<string, string>(CATALOG_FAMILIES.map((f) => [f.slug, f.label]));

const string = (description: string) => ({ type: "string", description });
const nullable = (type: string, description: string) => ({ type: [type, "null"], description });
const DATE = "The day as YYYY-MM-DD, on the place's clock.";
const TIME = "The time as HH:mm, 24 hours, on the place's clock.";

function tool(name: string, description: string, properties: Record<string, unknown>): ChatToolSpec & { strict: true } {
  return {
    name,
    description,
    strict: true,
    parameters: { type: "object", additionalProperties: false, required: Object.keys(properties), properties },
  };
}

export const CHAT_TOOLS: readonly ChatToolSpec[] = [
  tool("find_place", "Find one place by its name.", { name: string("The place's name as the guest wrote it.") }),
  tool("search_places", "Search Mesita's places by kind, by what the guest wants, and around a point.", {
    query: string("What the guest wants, in their own words: the kind, vibe, occasion or budget."),
    families: {
      type: "array",
      items: { type: "string", enum: [...CATALOG_FAMILY_SLUGS] },
      description: "The kinds of place asked for; empty if none.",
    },
    latitude: nullable("number", "From find_area; null to search around the guest."),
    longitude: nullable("number", "From find_area; null to search around the guest."),
  }),
  tool("find_area", "Turn a neighborhood, landmark, street or city into a point for search_places.", {
    area: string("The area as the guest wrote it, with its city if known."),
  }),
  tool("read_place", "Read one place: what it is, address, weekly hours, public phone, and whether it takes reservations.", {
    place_id: string("The id a tool or the facts gave."),
  }),
  tool("check_time", "Check whether a place is open, and whether it takes a table, at a day and time.", {
    place_id: string("The id a tool or the facts gave."),
    date: nullable("string", `${DATE} Null for right now.`),
    time: nullable("string", `${TIME} Null for right now.`),
  }),
  tool("my_reservations", "List this guest's own reservations.", {
    scope: { type: "string", enum: ["upcoming", "past"], description: "Tables still ahead, or finished ones." },
  }),
  tool("propose_reservation", "Put a card on the guest's screen to ask for a new table. Books nothing.", {
    place_id: string("The id a tool or the facts gave."),
    date: string(DATE),
    time: string(TIME),
    party_size: { type: "integer", description: "How many people, 1 to 10." },
    first_name: nullable("string", "The first name for the table; null for the guest's own."),
    last_name: nullable("string", "The last name for the table; null for the guest's own."),
    notes: nullable("string", "Anything the guest asked the place to know; null if nothing."),
  }),
  tool("propose_change", "Put a card on the guest's screen to change one of their tables. Changes nothing.", {
    reservation_id: string("The id my_reservations gave."),
    date: nullable("string", `${DATE} Null to keep it.`),
    time: nullable("string", `${TIME} Null to keep it.`),
    party_size: { type: ["integer", "null"], description: "How many people, 1 to 10; null to keep it." },
  }),
  tool("propose_cancel", "Put a card on the guest's screen to cancel one of their tables. Cancels nothing.", {
    reservation_id: string("The id my_reservations gave."),
  }),
];

/** What a visitor with no account may use (MESITA-7170, the guest web): the
 *  public looks. Nobody to book for, and no reservations to read. */
const VISITOR_TOOL_NAMES: ReadonlySet<string> = new Set(["find_place", "search_places", "find_area", "read_place", "check_time"]);
export const VISITOR_TOOLS: readonly ChatToolSpec[] = CHAT_TOOLS.filter((t) => VISITOR_TOOL_NAMES.has(t.name));

const zoneOf = (row: ChatPlaceRow) => placeZone(row as { timezone?: unknown; lng?: unknown });

/** Whether Mesita can ask this place for a table, as createReservation judges it. */
function takesTables(row: ChatPlaceRow): boolean {
  return isListed(row as never) && isReservable(row as never) && isPlaceProfileReady(row.content_state);
}

function openAt(row: ChatPlaceRow, at: Date): boolean | null {
  const clock = localClock(zoneOf(row), at);
  return clock ? isOpenAt(row.hours, clock.weekday, clock.minutes) : null;
}

/** A place as the model reads it: an allowlist, never the row. */
export function placeFacts(row: ChatPlaceRow, now: Date, from: Point | null, full: boolean) {
  const lat = num(row.lat);
  const lng = num(row.lng);
  const kinds = (Array.isArray(row.family_keys) ? row.family_keys as string[] : []).filter((k) => k !== "undefined");
  return {
    place_id: row.id,
    name: text(row.name),
    kinds: kinds.map((k) => FAMILY_LABEL.get(k) ?? k),
    address: text(row.address, 300) || null,
    about: text(row.description, full ? 1500 : ABOUT_MAX) || null,
    km_away: from && lat !== null && lng !== null ? Math.round(haversineKm(from.lat, from.lng, lat, lng) * 10) / 10 : null,
    open_now: openAt(row, now),
    takes_reservations: takesTables(row),
    ...(full
      ? { phone: text(row.phone) || null, weekly_hours: row.hours ?? null, local_time_now: `${zoneDay(now, zoneOf(row))} ${zoneTime(now, zoneOf(row))}` }
      : {}),
  };
}

type TicketPlace = { id?: unknown; name?: unknown; timezone?: unknown; lng?: unknown };
const placeOfTicket = (t: ChatTicket) => (t.place ?? null) as TicketPlace | null;

function ticketFacts(t: ChatTicket) {
  const place = placeOfTicket(t);
  const at = new Date(String(t.reserved_at));
  const zone = placeZone(place);
  return {
    reservation_id: t.id,
    place_id: place?.id ?? null,
    place: text(place?.name) || null,
    date: zoneDay(at, zone),
    time: zoneTime(at, zone),
    party_size: t.party_size ?? null,
    name: [t.guest_first_name, t.guest_last_name].map((n) => text(n)).filter(Boolean).join(" ") || null,
    notes: text(t.notes, NOTES_MAX) || null,
    status: t.ticket_status ?? null,
    // Why it ended with no table (END_REASONS, MESITA-7176).
    why_no_table: t.end_reason ?? null,
  };
}

type Refusal = { error: string };
const refuse = (error: string): Refusal => ({ error });

/** The instant a table is asked for, judged as the doors judge it
 *  (readCreateInput, createReservation, rescheduleReservation). */
function tableTime(row: ChatPlaceRow, date: string, time: string, now: Date): Date | Refusal {
  const zone = zoneOf(row);
  const at = zonedInstant(date, time, zone);
  if (!at || Number.isNaN(at.getTime())) return refuse("That day or time can't be read. Use YYYY-MM-DD and HH:mm.");
  if (at.getTime() <= now.getTime()) {
    return refuse(`That time has passed. It is ${zoneDay(now, zone)} ${zoneTime(now, zone)} at the place.`);
  }
  if (isBeyondBookingHorizon(at, now, zone)) return refuse(`Tables can be asked for until ${bookingHorizonDay(now, zone)}.`);
  if (slotInHours(row.hours, zone, at) === false) {
    return refuse(
      `The place takes no table then: the last one is ${LAST_TABLE_MINUTES} minutes before closing, and none between midnight and 6:00. Its hours are ${JSON.stringify(row.hours ?? null)}.`,
    );
  }
  return at;
}

function partyOf(v: unknown): number | Refusal {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_PARTY ? n : refuse(`A table is for 1 to ${MAX_PARTY} people.`);
}

const isRefusal = (v: unknown): v is Refusal => !!v && typeof v === "object" && "error" in v;

const PROPOSED = "The card is on the guest's screen. Nothing is sent until they tap its button.";

/** Runs one tool for this guest. A failure is an answer, never a throw. */
export async function runChatTool(
  deps: ChatToolDeps,
  state: ChatToolState,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  try {
    if (deps.bookingOff && name === "propose_reservation") {
      console.log("[chat-tools] propose_reservation refused: reservations is off");
      return refuse("You cannot book a new table here.");
    }
    const run = deps.visitor && !VISITOR_TOOL_NAMES.has(name) ? undefined : RUNNERS[name];
    return run ? await run(deps, state, args) : refuse("There is no such tool.");
  } catch (err) {
    console.error(`[chat-tools] ${name}:`, errorMessage(err));
    return refuse("That couldn't be looked up right now.");
  }
}

async function onePlace(deps: ChatToolDeps, state: ChatToolState, id: unknown): Promise<ChatPlaceRow | Refusal> {
  if (!isPlaceId(id)) return refuse("No such place. Use a place_id a tool gave, or find the place by name.");
  const row = state.places.get(id) ?? (await deps.readPlaces([id]))[0];
  if (!row) return refuse("That place isn't on Mesita anymore.");
  state.places.set(row.id, row);
  return row;
}

/** The guest's own live table, or a refusal: "not yours" reads "not found". */
async function ownTicket(deps: ChatToolDeps, id: unknown): Promise<ChatTicket | Refusal> {
  if (!isPlaceId(id)) return refuse("No such reservation. Use my_reservations first.");
  const row = (await deps.readTickets("upcoming", id)).find((t) => t.id === id);
  return row ?? refuse("The guest has no such table ahead.");
}

/** The ids' rows in the ids' order, inside `maxKm` of the point when given. */
async function placesInOrder(deps: ChatToolDeps, state: ChatToolState, ids: string[], center: Point | null, maxKm: number | null) {
  const rows = new Map((await deps.readPlaces(ids)).map((r) => [r.id, r]));
  const kept = ids.flatMap((id) => rows.get(id) ?? []).filter((r) => {
    if (!center || maxKm === null) return true;
    const lat = num(r.lat);
    const lng = num(r.lng);
    return lat !== null && lng !== null && haversineKm(center.lat, center.lng, lat, lng) <= maxKm;
  }).slice(0, deps.limit);
  for (const r of kept) state.places.set(r.id, r);
  return kept;
}

function spendGoogle(state: ChatToolState): Refusal | null {
  if (state.googleCalls >= GOOGLE_CALLS_MAX) return refuse("No more name searches this turn. Answer with what you have.");
  state.googleCalls++;
  return null;
}

type Runner = (deps: ChatToolDeps, state: ChatToolState, args: Record<string, unknown>) => Promise<unknown>;

const RUNNERS: Record<string, Runner> = {
  find_place: async (deps, state, args) => {
    const name = text(args.name);
    if (name.length < 2) return refuse("A name is needed.");
    const spent = spendGoogle(state);
    if (spent) return spent;
    const ids = await deps.search(name, parseChatIntent({ placeName: name }), deps.anchor, deps.limit);
    const rows = await placesInOrder(deps, state, ids, null, null);
    return rows.length > 0
      ? { places: rows.map((r) => placeFacts(r, deps.now(), deps.anchor, false)) }
      : { places: [], note: "Mesita has no place by that name." };
  },

  search_places: async (deps, state, args) => {
    const lat = num(args.latitude);
    const lng = num(args.longitude);
    const area = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
    const center = area ?? deps.anchor;
    const query = text(args.query, 500);
    const around = async (families: unknown) => {
      const intent = parseChatIntent({ families, nearby: center !== null, qualitative: query });
      // Deep reads the whole catalog, so an area asks for more and keeps the near ones.
      const ids = await deps.search(query, intent, center, area ? deps.limit * 4 : deps.limit);
      const rows = await placesInOrder(deps, state, ids, area, area ? NEAR_AREA_KM : null);
      return rows.map((r) => placeFacts(r, deps.now(), center, false));
    };
    const places = await around(args.families);
    if (places.length > 0) return { places };
    // A kind is a strict filter: a taquería open for dinner may not be in
    // Dinner, so an empty answer looks once more at every kind (MESITA-7169).
    if (parseChatIntent({ families: args.families }).families.length > 0) {
      const others = await around([]);
      if (others.length > 0) {
        return {
          places: others,
          note: "None of these is listed under the kind asked for. Offer one only if its facts fit what the guest wants, and say plainly when it is something else.",
        };
      }
    }
    return { places: [], note: "Mesita has no place like that there." };
  },

  find_area: async (deps, state, args) => {
    const area = text(args.area);
    if (area.length < 2) return refuse("An area is needed.");
    const spent = spendGoogle(state);
    if (spent) return spent;
    const hit = await deps.findArea(area);
    return hit ? { area: hit.name, address: hit.address, latitude: hit.lat, longitude: hit.lng } : refuse("That area wasn't found.");
  },

  read_place: async (deps, state, args) => {
    const row = await onePlace(deps, state, args.place_id);
    return isRefusal(row) ? row : placeFacts(row, deps.now(), deps.anchor, true);
  },

  check_time: async (deps, state, args) => {
    const row = await onePlace(deps, state, args.place_id);
    if (isRefusal(row)) return row;
    const now = deps.now();
    const zone = zoneOf(row);
    const at = args.date || args.time
      ? zonedInstant(text(args.date) || zoneDay(now, zone), text(args.time) || zoneTime(now, zone), zone)
      : now;
    if (!at || Number.isNaN(at.getTime())) return refuse("That day or time can't be read. Use YYYY-MM-DD and HH:mm.");
    const table = takesTables(row) ? tableTime(row, zoneDay(at, zone), zoneTime(at, zone), now) : refuse("This place takes no reservations on Mesita.");
    return {
      place: text(row.name),
      day: localClock(zone, at)?.weekday ?? null,
      date: zoneDay(at, zone),
      time: zoneTime(at, zone),
      // Null: Mesita has no hours for this place.
      open: openAt(row, at),
      table_can_be_asked_for: !isRefusal(table),
      ...(isRefusal(table) ? { why_not: table.error } : {}),
    };
  },

  my_reservations: async (deps, _state, args) => ({
    reservations: (await deps.readTickets(args.scope === "past" ? "past" : "upcoming")).map(ticketFacts),
  }),

  propose_reservation: async (deps, state, args) => {
    const row = await onePlace(deps, state, args.place_id);
    if (isRefusal(row)) return row;
    if (!takesTables(row)) return refuse("This place takes no reservations on Mesita.");
    const at = tableTime(row, text(args.date), text(args.time), deps.now());
    if (isRefusal(at)) return at;
    const party = partyOf(args.party_size);
    if (isRefusal(party)) return party;
    const first = text(args.first_name, 60) || deps.guestName.first;
    const last = text(args.last_name, 60) || deps.guestName.last;
    if (!first || !last) return refuse("Ask for the first and last name the table is under.");
    // One live table per place (MESITA-3640): the door refuses a second.
    const live = (await deps.readTickets("upcoming")).find((t) => placeOfTicket(t)?.id === row.id);
    if (live) return { ...refuse("The guest already has a table there. Offer to change it."), table: ticketFacts(live) };
    state.proposal = {
      kind: "book",
      place_id: row.id,
      place_name: text(row.name),
      timezone: zoneOf(row),
      reserved_at: at.toISOString(),
      party_size: party,
      first_name: first,
      last_name: last,
      notes: text(args.notes, NOTES_MAX) || null,
    };
    return { proposed: PROPOSED, place: text(row.name), date: args.date, time: args.time, party_size: party, name: `${first} ${last}` };
  },

  propose_change: async (deps, state, args) => {
    const ticket = await ownTicket(deps, args.reservation_id);
    if (isRefusal(ticket)) return ticket;
    const row = await onePlace(deps, state, placeOfTicket(ticket)?.id);
    if (isRefusal(row)) return row;
    const was = ticketFacts(ticket);
    const at = tableTime(row, text(args.date) || was.date, text(args.time) || was.time, deps.now());
    if (isRefusal(at)) return at;
    const party = partyOf(args.party_size ?? ticket.party_size);
    if (isRefusal(party)) return party;
    if (at.getTime() === Date.parse(String(ticket.reserved_at)) && party === ticket.party_size) {
      return refuse("That is the table they already have. Ask what to change.");
    }
    state.proposal = {
      kind: "change",
      reservation_id: ticket.id,
      place_id: row.id,
      place_name: text(row.name),
      timezone: zoneOf(row),
      reserved_at: at.toISOString(),
      party_size: party,
    };
    return { proposed: PROPOSED, from: was, date: zoneDay(at, zoneOf(row)), time: zoneTime(at, zoneOf(row)), party_size: party };
  },

  propose_cancel: async (deps, state, args) => {
    const ticket = await ownTicket(deps, args.reservation_id);
    if (isRefusal(ticket)) return ticket;
    const place = placeOfTicket(ticket);
    state.proposal = {
      kind: "cancel",
      reservation_id: ticket.id,
      place_id: String(place?.id ?? ""),
      place_name: text(place?.name),
      timezone: placeZone(place),
      reserved_at: String(ticket.reserved_at),
      party_size: Number(ticket.party_size),
    };
    return { proposed: PROPOSED, table: ticketFacts(ticket) };
  },
};
