// Supabase Edge Function — admin-premier-ops
//
// MESITA-6465 (pricing plan step 2, part 5 of 5): an operator's hand on a
// Premier subscription row, from Admin › Pricing › Premier subscriptions.
// Super-admins only. Each write lands through premier-subscriptions.ts (the
// one writer) and writes an admin_operator_events row (source
// admin-premier-ops: who, what, when, before and after). The work is
// _shared/premier/admin-premier-ops.ts.
//
// Body: { action: "list", place_id? }
//     | { action: "resync", row_id, note? }
//     | { action: "release_reservation", row_id, note }
//     | { action: "set_tier_override", row_id, tier: 1 | 2 | null, until?, note }
// Response: list { ok, rows, livemode, stripe_ready }
//         | resync { ok, outcome, before, after, stripe_status, latest_invoice? }
//         | release_reservation { ok, released, before }
//         | set_tier_override { ok, outcome: set | cleared, before, after, place_tier }
// Errors: 400 bad_request · 401 signed out · 403 not a super-admin
//         · 404 not_found · 409 other_mode | not_a_reservation | checkout_paid
//         | row_moved | not_live · 502 stripe_unavailable · 503 not_configured (env_var)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { handleAdminPremierOps } from "../_shared/premier/admin-premier-ops.ts";

serveJson("admin-premier-ops", handleAdminPremierOps);
