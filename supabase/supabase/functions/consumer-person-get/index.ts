// Supabase Edge Function — consumer-person-get
//
// Social's person card (MESITA-2609, Pato: "a list of notifications of exactly
// that user … just all the historic feed scrollable"; its own name since
// MESITA-3042, it was consumer-activity-list's "history" scope). The
// member behind one feed event, named by a like's rule
// (place_activity_visible), and every one of their events, saved and viewed,
// newest first, with the place cards (place_activity_history_by).
//
// Body: { place_id, kind, at, first? }   (the feed event that names the member)
//   → { ok: true, person, items: [{ placeId, kind, at, place? }] }
//   kind is saved | viewed; at an ISO time; first an integer, clamped 1…24
//   (PAGE_MAX); anything else for first = no paging.
// Body: { fill: [place ids] }            (the next page's cards, at most 24)
//   → { ok: true, places: [card] }
// Refusals: 400 { ok: false, error } for a bad place_id, kind, at or fill;
// 500 when a read fails. A signed-in guest only.
//
// Paged like Home (MESITA-3212, Pato: "use loading pagination too when loading
// profiles"): with `first`, every event comes back but only the first `first`
// places of each verb carry a card, and the card asks for the rest by id as
// its grid nears them. A place that fill does not return is unlisted, and the
// card drops it. Without `first`, every event carries its card and unlisted
// places are dropped here, so a browser open across a deploy keeps working.
//
// The event names the member because no member id reaches the client
// (MESITA-2460). A deleted or private member returns person null and no
// items; a Public one is their first name, age and sex
// (MESITA-4854); a private viewer gets null too. A shared handle leaves whole
// (MESITA-4858): the viewer needs no Instagram of their own.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isActivityKind, isMesitaPlaceId } from "../_shared/social/place-activity.ts";
import { readCards } from "../_shared/social/place-activity-read.ts";
import { PAGE_MAX, type PersonBody, readPersonCard } from "../_shared/social/person-card.ts";

serveJson("consumer-person-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const viewerId = user.id;

  const bodyRes = await readJson<PersonBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  // A later page: only place cards, which the browse view already shows to
  // anyone, so it needs no event and reads no member.
  if (body.fill !== undefined) {
    if (!Array.isArray(body.fill) || !body.fill.every(isMesitaPlaceId)) {
      return json({ ok: false, error: "fill must be Mesita place ids" }, 400);
    }
    if (body.fill.length > PAGE_MAX) {
      return json({ ok: false, error: `fill takes at most ${PAGE_MAX} ids` }, 400);
    }
    const filled = await readCards(admin, body.fill as string[]);
    if (!filled.ok) return json({ ok: false, error: filled.error }, 500);
    return json({ ok: true, places: [...filled.cards.values()] });
  }

  const placeId = body.place_id;
  if (!isMesitaPlaceId(placeId)) {
    return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  }
  if (!isActivityKind(body.kind)) {
    return json({ ok: false, error: "kind must be saved or viewed" }, 400);
  }
  if (typeof body.at !== "string" || !Number.isFinite(Date.parse(body.at))) {
    return json({ ok: false, error: "at must be the event's time" }, 400);
  }

  return await readPersonCard(
    { admin },
    { viewerId, placeId, kind: body.kind, at: body.at, first: body.first },
  );
});
