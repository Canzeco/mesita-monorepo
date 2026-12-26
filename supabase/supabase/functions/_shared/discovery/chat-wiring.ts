// What the chat's tools stand on (MESITA-7163): the three pipelines, Google's
// area lookup, the guest-visible place read, and this guest's own name and
// tickets, over consumer-memo-ask's one database client. Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { zoneDay, zoneTime, localClock, mexicoZone } from "../core/local-time.ts";
import { capabilityOn } from "../core/capabilities.ts";
import { errorMessage } from "../core/errors.ts";
import { isUuid } from "../core/input.ts";
import { readConsumerName } from "../consumers/consumer-doc.ts";
import { readPlaces } from "../places/place-read.ts";
import { listGuestReservations } from "../reservations/reservation-list.ts";
import { areaMesitaPlaces } from "./area-chat.ts";
import { type ChatPipelines, type ChatPlace, runChatAgent } from "./chat-agent.ts";
import {
  CHAT_PLACE_COLUMNS,
  type ChatPlaceRow,
  type ChatTicket,
  type ChatToolDeps,
  type ChatToolState,
  placeFacts,
  type Point,
} from "./chat-tools.ts";
import { deepDepsFor, runDeepPipeline } from "./deep-pipeline.ts";
import { type DiscoveryConfig, loadDiscoveryConfig } from "./discovery-config.ts";
import { chatAreaPoint, nameGooglePlaces } from "./name-chat-lookup.ts";

/** Reservations one answer may list. */
const TICKETS_MAX = 20;
/** Places an earlier turn named that the next one is reminded of. */
const SEEN_MAX = 12;
/** Cards under one answer. */
const CARDS_MAX = 5;

const toChatPlace = (why: ChatPlace["why"]) => (row: Record<string, unknown>): ChatPlace => ({
  id: String(row.id ?? ""),
  slug: typeof row.slug === "string" ? row.slug : null,
  name: String(row.name ?? ""),
  address: typeof row.address === "string" ? row.address : null,
  familyKeys: Array.isArray(row.family_keys) ? (row.family_keys as string[]) : [],
  rating: typeof row.google_stars_overall === "number" ? row.google_stars_overall : null,
  reviewCount: typeof row.google_review_count === "number" ? row.google_review_count : null,
  about: typeof row.description === "string" ? row.description.slice(0, 280) : null,
  distanceKm: typeof row.distance_km === "number" ? row.distance_km : null,
  why,
});

/** The pipelines one search may call, around `center`. */
function chatPipelines(
  admin: SupabaseClient,
  discovery: DiscoveryConfig,
  center: Point | null,
  openaiKey: string,
  limit: number,
): ChatPipelines {
  return {
    hasAnchor: center !== null,
    // Google's name is canonical (MESITA-2896): Text Search, kept where
    // Mesita holds the place.
    name: async (placeName) =>
      (await nameGooglePlaces(admin, discovery.general, placeName, center, limit))
        .map((row) => toChatPlace("name")(row as unknown as Record<string, unknown>)),
    area: async (families) =>
      ((await areaMesitaPlaces(admin, discovery, { center, families, limit })) ?? []).map(toChatPlace("area")),
    deep: async (text, families) =>
      (await runDeepPipeline({
        query: text,
        families,
        config: { ...discovery.deep, limit },
        ...deepDepsFor(admin, discovery.general, openaiKey),
      })).places.map((p) => ({ ...p, distanceKm: null, why: "deep" as const })),
  };
}

export async function chatToolDeps(
  admin: SupabaseClient,
  /** Null: a visitor with no account (MESITA-7170). */
  userId: string | null,
  anchor: Point | null,
  openaiKey: string,
): Promise<ChatToolDeps> {
  const [discovery, name, reservationsOn] = await Promise.all([
    loadDiscoveryConfig(admin),
    userId ? readConsumerName(admin, userId) : { first: "", last: "" },
    capabilityOn(admin, "reservations"),
  ]);
  return {
    now: () => new Date(),
    visitor: userId === null,
    bookingOff: !reservationsOn,
    anchor,
    guestName: name,
    limit: discovery.deep.limit,
    search: async (query, intent, center, limit) =>
      (await runChatAgent(query, intent, chatPipelines(admin, discovery, center, openaiKey, limit), limit))
        .places.map((p) => p.id),
    findArea: (text) => chatAreaPoint(text, anchor),
    readPlaces: async (ids) => {
      if (ids.length === 0) return [];
      const { data, error } = await readPlaces(admin, CHAT_PLACE_COLUMNS, { guestVisible: true }).in("id", ids);
      if (error) throw new Error(error.message);
      return (data ?? []) as ChatPlaceRow[];
    },
    // The guest's own rows: the read is keyed on this user, whatever the model asks.
    readTickets: async (scope, id) => {
      if (userId === null) return [];
      const res = await listGuestReservations(admin, userId, scope, TICKETS_MAX, id);
      const body = await res.json() as { ok?: boolean; error?: string; reservations?: ChatTicket[] };
      if (!body.ok) throw new Error(body.error ?? "reservations unread");
      return body.reservations ?? [];
    },
  };
}

/** The place ids the app sent back, checked. The rows behind them are read
 *  guest-visible, so an id grants nothing. */
export function seenPlaceIds(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(isUuid))].slice(-SEEN_MAX) : [];
}

/** What the model knows before it looks anything up: the clock, the guest's
 *  name, whether they shared a location, and the places already named. */
export async function chatFacts(deps: ChatToolDeps, state: ChatToolState, seen: string[]): Promise<string> {
  const now = deps.now();
  const zone = mexicoZone(deps.anchor?.lng ?? null);
  let rows: ChatPlaceRow[] = [];
  try {
    rows = await deps.readPlaces(seen);
  } catch (err) {
    console.error("[chat-wiring] seen places:", errorMessage(err));
  }
  for (const r of rows) state.places.set(r.id, r);
  return JSON.stringify({
    now: { weekday: localClock(zone, now)?.weekday, date: zoneDay(now, zone), time: zoneTime(now, zone), time_zone: zone },
    guest: deps.visitor
      // The map's centre, never the visitor's own spot: the web does not ask for it.
      ? { signed_in: false, map_on_screen: deps.anchor !== null, shared_location: false }
      : {
        first_name: deps.guestName.first || null,
        last_name: deps.guestName.last || null,
        shared_location: deps.anchor !== null,
      },
    ...(deps.bookingOff ? { booking_available: false } : {}),
    places_named_earlier: rows.map((r) => placeFacts(r, now, deps.anchor, false)),
  });
}

/** The turn's places whose name the answer says, in the order it says them. */
export function namedPlaces(state: ChatToolState, answer: string) {
  const said = answer.toLocaleLowerCase();
  return [...state.places.values()]
    .map((r) => ({ r, at: r.name ? said.indexOf(String(r.name).toLocaleLowerCase()) : -1 }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .slice(0, CARDS_MAX)
    .map(({ r }) => ({
      id: r.id,
      slug: r.slug ?? null,
      name: r.name,
      address: r.address ?? null,
      photo: r.profile_photo ?? null,
      // The card's facts (MESITA-7184): its kind, and the hours the app reads
      // Open or Closed from, with the same code as every other card.
      kind: r.category_label ?? null,
      hours: r.hours ?? null,
      timezone: r.timezone ?? null,
      takes_reservations: placeFacts(r, new Date(), null, false).takes_reservations,
    }));
}
