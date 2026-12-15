// Supabase Edge Function — admin-config-update
//
// THE admin config write: the sections registered in
// _shared/admin/config-sections.ts (discovery, enricher, models, reservations,
// notifications, money, checkout_copy, edition), one door (MESITA-1724):
//
//   POST { section: "<key>", expectedUpdatedAt, … }
//
// The rest of the body is the section's own payload: `{ config }` for the
// whole-blob sections, the flat knobs for `enricher`, per-key merges for
// `notifications`, `money`, `checkout_copy` and `edition`. Every save carries the `updatedAt` the
// page loaded as `expectedUpdatedAt`; a missing or stale one is 409
// (`config_conflict`). The response is the section's own success shape.
//
// This file is a dispatcher and nothing else: CORS, method, env, auth,
// super-admin, look the section up in _shared/admin/config-sections.ts, delegate.
// Per-section validation lives in that section's module — the enricher's
// image-funnel lock, the models rebuild, the stale-save 409 — never here.
//
// Auth: caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonError, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import {
  CONFIG_SECTION_KEYS,
  writeConfigSection,
} from "../_shared/admin/config-sections.ts";

serveJson("admin-config-update", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const userId = user.id;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const key = typeof body.section === "string" ? body.section.trim() : "";
  if (!key) {
    return jsonError(
      `section required — one of ${CONFIG_SECTION_KEYS.join(", ")}`,
      400,
    );
  }

  return await writeConfigSection({ admin, userId, body }, key);
});
