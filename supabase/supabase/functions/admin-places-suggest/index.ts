// Supabase Edge Function — admin-places-suggest (product caller)
//
// Manage Single Place name bar. Same Name Deep Search engine as consumer
// Search (`_shared/discovery/name-pipeline.ts`, `runAdminNamePipeline`, mode deep):
// Google Autocomplete + Text Search, one list after dropping overlaps. A mode
// other than fast or deep is a 400 `unknown_mode`; Google failing on every
// query a mode ran is a 502 (MESITA-2894).
// Super-admin gated.
//
// Body: { input, sessionToken?, mode?: "fast" | "deep" (default deep) }
//
// Auth: caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { runAdminNamePipeline } from "../_shared/discovery/name-pipeline.ts";

type Body = {
  input?: string;
  sessionToken?: string;
  mode?: unknown;
};

serveJson("admin-places-suggest", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  // Word by Admin's caps (MESITA-2322), never the consumer bar's.
  return await runAdminNamePipeline(env, {
    input: body.input,
    sessionToken: body.sessionToken,
    mode: body.mode == null ? "deep" : String(body.mode),
  });
});
