// Supabase Edge Function — admin-verifications-list
//
// MESITA-5674. Admin › Manage › Verifications: every pending "I run this
// place" request across places, oldest first (200 at most), each with its
// place's name and the WhatsApp number to write to. Read-only: a request is
// decided in business-verification-decide.
//
// Body: none
// Response: { ok: true, pending: PendingVerification[] }
//   PendingVerification = { id, place_id, place_name, consumer_id, name, role,
//                           contact, note, created_at, phone, instagram_handle,
//                           member_number }
// Auth: caller's JWT email must be in public.super_admins (403 otherwise).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleAdminVerificationsList } from "../_shared/business/place-verification.ts";

serveJson("admin-verifications-list", handleAdminVerificationsList);
