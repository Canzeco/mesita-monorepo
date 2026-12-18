// Supabase Edge Function — admin-verifications-list
//
// MESITA-5674. Admin › Manage › Verifications: every pending "I run this
// place" request across places, oldest first (200 at most), each with its
// place's name and the WhatsApp number to write to. Read-only: a request is
// decided in business-verification-decide.
//
// Body: none
// Response: { ok: true, pending: PendingVerification[], more: boolean,
//             decided: DecidedVerification[] } (the newest 50 decisions, MESITA-7323)
//   PendingVerification: _shared/business/pending-verification.ts, the one
//   type the admin console imports (MESITA-5909). `contact` is E.164 and
//   `whatsapp_url` the wa.me link built from it; `more` is true only when a
//   request past the 200 shown is waiting.
// Auth: caller's JWT email must be in public.super_admins (403 otherwise).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleAdminVerificationsList } from "../_shared/business/place-verification.ts";

serveJson("admin-verifications-list", handleAdminVerificationsList);
