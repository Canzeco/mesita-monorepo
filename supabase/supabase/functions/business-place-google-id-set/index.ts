// Supabase Edge Function — business-place-google-id-set
//
// MESITA-7107. Super-admin only. Give a place its right Google Place ID when
// Google changed it and Mesita could not tell by itself. Google must know the
// ID, and no other Mesita place may have it; then Fast Update runs under it.
// The old ID stays in the place's history. The place's Admin tab calls it.
//
// Body: { placeId, googlePlaceId }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleGoogleIdSet } from "../_shared/places/google-id-staff.ts";

serveJson("business-place-google-id-set", handleGoogleIdSet);
