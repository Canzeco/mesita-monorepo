// Who is calling Mesita's one number: a place's line, a guest's account, or
// both (agent-caller-identify, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import {
  guestName,
  lineName,
  placesByCallerLine,
  placeNames,
  sameLine,
  speakable,
  ticketsOfConsumers,
  ticketsOfPlace,
} from "./agent-tools.ts";
import { placeZone } from "../core/local-time.ts";
import { loadPlaceNotes, notesForCall } from "../places/place-notes.ts";

/** The caller behind `tail` (10 digits); `expect` picks the lane or 404s. */
export async function identifyCaller(
  admin: SupabaseClient,
  tail: string,
  expect: "place" | "guest" | null,
): Promise<Response> {
  // ── A place's line (one place, or a group's shared desk) ──────────────────
  const linePlaces = await placesByCallerLine(admin, tail);
  let place: Record<string, unknown> | null = null;
  if (linePlaces.length > 0) {
    const perPlace = await Promise.all(linePlaces.map(async (p) => ({
      p,
      notes: notesForCall(await loadPlaceNotes(admin, p.id)),
      tickets: await ticketsOfPlace(admin, p.id, 8),
    })));
    const notes = perPlace.length === 1
      ? perPlace[0].notes
      : perPlace.filter((x) => x.notes).map((x) => `${x.p.name ?? ""}: ${x.notes}`).join(" · ");
    place = {
      name: lineName(linePlaces),
      notes,
      // Soonest first across the line's places; each names its place.
      tickets: perPlace
        .flatMap((x) => x.tickets.map((t) => ({ t, p: x.p })))
        .sort((a, b) => Date.parse(a.t.reserved_at) - Date.parse(b.t.reserved_at))
        .slice(0, 8)
        .map(({ t, p }) => speakable(t, p.name ?? "", placeZone(p))),
    };
  }

  // ── A guest's account ─────────────────────────────────────────────────────
  const { data: candidates, error } = await admin
    .from("consumers")
    .select("id, full_name, first_name, last_name, phone")
    .ilike("phone", `%${tail}%`)
    .limit(10);
  if (error) return json({ ok: false, error: `guest lookup failed: ${error.message}` }, 500);
  type C = { id: string; full_name: string | null; first_name: string | null; last_name: string | null; phone: string | null };
  const matches = ((candidates ?? []) as C[]).filter((c) => sameLine(c.phone, tail));
  let guest: Record<string, unknown> | null = null;
  if (matches.length > 1) {
    // One number on several accounts: whose bookings these are cannot be told
    // from the caller ID, so none are read out under the first account's
    // name. The agent asks for the reference code instead (ticketByCode).
    guest = {
      name: "(sin nombre)",
      first_name: "",
      tickets: [],
      ambiguous: true,
      say: "Este número está en más de una cuenta: pida el código de referencia de la reservación.",
    };
  } else if (matches.length > 0) {
    const tickets = await ticketsOfConsumers(admin, matches.map((m) => m.id), 5);
    const names = await placeNames(admin, [...new Set(tickets.map((t) => t.project_id))]);
    guest = {
      name: guestName(matches[0], "(sin nombre)"),
      first_name: matches[0].first_name ?? "",
      tickets: tickets.map((t) =>
        speakable(t, names.get(t.project_id)?.name ?? "", names.get(t.project_id)?.zone ?? placeZone(null))
      ),
    };
  }

  if (!place && !guest) {
    return json({ ok: false, kind: "unknown", reason: "no Mesita place or account with this number" }, 404);
  }
  if (expect === "place" && !place) {
    return json({ ok: false, kind: "guest", reason: "this number is not a Mesita place's line" }, 404);
  }
  if (expect === "guest" && !guest) {
    return json({ ok: false, kind: "place", reason: "this number is not a Mesita account" }, 404);
  }
  const kind = place && guest ? "both" : place ? "place" : "guest";
  return json({ ok: true, kind, ...(place ? { place } : {}), ...(guest ? { guest } : {}) });
}
