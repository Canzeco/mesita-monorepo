// Supabase Edge Function — business-place-google-update
//
// MESITA-3157. Super-admin only. Update one place's Google data from its
// Admin page in the Business app (Pato: "add also update button there.
// Enrich, Update"). The body is `_shared/places/google-update-handler.ts`, shared
// with admin-place-google-update.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleGooglePlaceUpdate } from "../_shared/places/google-update-handler.ts";

serveJson("business-place-google-update", (req) => handleGooglePlaceUpdate(req, "business-place-google-update"));
