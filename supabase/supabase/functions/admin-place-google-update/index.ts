// Supabase Edge Function — admin-place-google-update (MESITA-2737)
//
// Super-admin only. Refreshes Google factuals for one place, never its photos
// (MESITA-3931). Respects field pins,
// never blanks a filled field and never writes the review list (MESITA-3844).
// Does not enqueue Enrich. Audited via source_sync.lastGoogleUpdateAt.
//
// Local:  supabase functions serve admin-place-google-update
// Deploy: supabase functions deploy admin-place-google-update

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleGooglePlaceUpdate } from "../_shared/places/google-update-handler.ts";

serveJson("admin-place-google-update", (req) => handleGooglePlaceUpdate(req, "admin-place-google-update"));
