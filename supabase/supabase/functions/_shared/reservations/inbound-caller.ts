// Is it a place's saved number calling Mesita's one line, and which place's
// (agent-caller-identify, MESITA-5448, MESITA-7159)?

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import {
  lineName,
  placesByCallerLine,
  speakable,
  ticketsOfPlace,
} from "./agent-tools.ts";
import { placeZone } from "../core/local-time.ts";
import { loadPlaceNotes, notesForCall } from "../places/place-notes.ts";

/** The place, or the group's shared desk, behind `tail` (10 digits); 404 for
 *  any other number. */
export async function identifyCaller(admin: SupabaseClient, tail: string): Promise<Response> {
  const linePlaces = await placesByCallerLine(admin, tail);
  if (linePlaces.length === 0) {
    return json({ ok: false, kind: "unknown", reason: "not the saved number of a Mesita place" }, 404);
  }
  const perPlace = await Promise.all(linePlaces.map(async (p) => ({
    p,
    notes: notesForCall(await loadPlaceNotes(admin, p.id)),
    tickets: await ticketsOfPlace(admin, p.id, 8),
  })));
  const notes = perPlace.length === 1
    ? perPlace[0].notes
    : perPlace.filter((x) => x.notes).map((x) => `${x.p.name ?? ""}: ${x.notes}`).join(" · ");
  return json({
    ok: true,
    kind: "place",
    place: {
      name: lineName(linePlaces),
      notes,
      // Soonest first across the line's places; each names its place.
      tickets: perPlace
        .flatMap((x) => x.tickets.map((t) => ({ t, p: x.p })))
        .sort((a, b) => Date.parse(a.t.reserved_at) - Date.parse(b.t.reserved_at))
        .slice(0, 8)
        .map(({ t, p }) => speakable(t, p.name ?? "", placeZone(p))),
    },
  });
}
