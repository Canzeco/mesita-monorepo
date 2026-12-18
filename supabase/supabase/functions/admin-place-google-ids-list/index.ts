// Supabase Edge Function — admin-place-google-ids-list
//
// MESITA-7107. Super-admin only. The places whose Google Place ID waits for a
// person: gone, moved or taken. Admin › Issues lists them.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleGoogleIdsList } from "../_shared/places/google-id-staff.ts";

serveJson("admin-place-google-ids-list", handleGoogleIdsList);
