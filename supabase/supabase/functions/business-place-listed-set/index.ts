// Supabase Edge Function — business-place-listed-set
//
// MESITA-3104. Super-admin only. List or unlist a place (places.state active ↔ paused), from the place page in the
// Business app. The body is `_shared/places/place-listed-handler.ts`, shared with admin-place-listed-set.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleSetPlaceListed } from "../_shared/places/place-listed-handler.ts";

serveJson("business-place-listed-set", (req) => handleSetPlaceListed(req, "business-place-listed-set"));
