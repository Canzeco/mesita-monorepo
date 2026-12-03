// Supabase Edge Function — business-place-enrich
//
// MESITA-3104. Super-admin only. Start the full Enrich for one or more places, from the place page in the
// Business app. The body is `_shared/enrich/enrich-place-handler.ts`, shared with admin-place-enrich.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleEnrichPlace } from "../_shared/enrich/enrich-place-handler.ts";

serveJson("business-place-enrich", (req) => handleEnrichPlace(req, "business-place-enrich"));
