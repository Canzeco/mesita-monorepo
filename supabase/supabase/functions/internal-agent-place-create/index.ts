// Supabase Edge Function — internal-agent-place-create (internal caller)
//
// MESITA-6272: creates up to 4 places named by Google place id
// (_shared/places/agent-place-create.ts), so an agent can add a place with no
// operator session. Each is an UNOWNED listing built by the same flow as
// admin-place-create (handleCreatePlace), with no on-open gate; a held id is
// reported as skipped, never re-created. Nothing schedules it: a create
// happens only when someone calls it.
//
// An agent starts it with the Supabase MCP `execute_sql`, using the vault
// key pg_cron already uses (no new secret):
//
//   select net.http_post(
//     url := 'https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/internal-agent-place-create',
//     headers := jsonb_build_object(
//       'Content-Type', 'application/json',
//       'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
//                                      where name = 'scheduler_service_role_key'),
//       'X-Internal-Caller', 'agent-create'),
//     body := jsonb_build_object('googlePlaceIds', jsonb_build_array('ChIJ…')),
//     timeout_milliseconds := 120000);
//
// then reads { created, skipped } from net._http_response.
//
// Body: { googlePlaceIds: string[] } (1..4).
// Auth: verify_jwt = true + requireInternalRequest (service-role bearer).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { agentPlaceCreate } from "../_shared/places/agent-place-create.ts";

serveJson("internal-agent-place-create", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  return await agentPlaceCreate(ctx, req);
});
