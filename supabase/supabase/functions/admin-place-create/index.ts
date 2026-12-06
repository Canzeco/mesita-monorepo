// Supabase Edge Function — admin-place-create (admin caller / LIVE admin create path)
//
// The admin-app equivalent of business-place-create (retired,
// MESITA-2090): an admin operator
// passes a Google Places `placeId` and gets back the ugly profile (Create
// 1–4, content_state ready, enriched_at null). Enricher is NOT queued —
// Enrich / Create+Enrich is a second call; guests vote on the Enrich tab.
// Core: createMinimalPlace (_shared/places/create-place.ts), which never seeds Enricher.
//
// `onOpen: true` marks a create that an OPEN caused (a Google-only row's
// name on Single Place › Find, MESITA-2298): Configurations › Creation ›
// "Create the profile on open · admin app" gates it with 403
// `create_on_open_off`. The explicit Create button sends no flag and is
// never gated.
//
// Roles are simple now: admins create from the admin app via THIS function.
// business-place-create retired with web-business (MESITA-2090).
//
// Gating: operator JWT → the admin allowlist (requireSuperAdmin checks the
// public.super_admins table — that table IS the admin allowlist; this is the
// same gate every other admin-* EF uses).
//
// Difference vs the retired business-place-create: NO managers upsert — an
// admin creates an UNOWNED listing. Ownership landed only when a business
// claimed it and admin-web-decide-verification approved, and both doors were
// retired in MESITA-2090.
//
// Local:  supabase functions serve admin-place-create
// Deploy: supabase functions deploy admin-place-create

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { handleCreatePlace } from "../_shared/places/create-place-handler.ts";
import { adminCreateFailed, adminCreateOnOpenGate, adminCreateReply } from "../_shared/places/create-place-gates.ts";
import { parseGooglePlaceId } from "../_shared/places/place-id.ts";

type Body = { placeId?: string; onOpen?: boolean };

serveJson("admin-place-create", async (req) => {
  const ctx = await requireAdminRequest(req, "Only admins can create places.");
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  // Parse input.
  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = parseGooglePlaceId(bodyRes.body.placeId);
  if (!placeId) return json({ ok: false, error: "placeId is required" }, 400);

  // No lookup and no race answer: a held id is createMinimalPlace's 409.
  return await handleCreatePlace({ admin }, { googlePlaceId: placeId }, {
    callerName: "admin-place-create",
    gate: () => adminCreateOnOpenGate(admin, user.id, placeId, bodyRes.body.onOpen === true),
    onFailed: adminCreateFailed(admin, user.id, placeId),
    reply: adminCreateReply(admin, user.id, placeId),
  });
});
