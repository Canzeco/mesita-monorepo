// Supabase Edge Function — supabase-edgefunc-get-memo-config (internal caller)
//
// Memo's own configuration, served to Memo. The endpoint that makes up Memo's
// entire data surface (see _shared/discovery/memo-data.ts); Memo itself holds no database
// client.
//
// Slices of the `app_config` singleton in ONE read:
//   • greeting     — memo_config.greeting, the consumer Ask AI opener. Null
//                    when blank so clients keep their in-code fallback.
//   • instructions — discovery_config.chat.prompt (Discovery › Deep Pipeline
//                    box). Null when blank, so the caller falls back to the
//                    in-code SYSTEM_PROMPT. The leftover
//                    memo_config.instructions persona is no longer served
//                    (MESITA-2338): a blank box means Mesita's default.
//   • model        — models_config.memo.model (admin Models page; never blank,
//                    loadModelsConfig defaults it).
//
// Read side for Memo. Greeting still has no editor (memo_config.greeting).
// The Chat persona writes through admin-web-update-config's `discovery` section
// (discovery_config.chat.prompt).
//
// Naming: actor-origin-verb-noun → supabase · edgefunc · get · memo-config.
// Auth: verify_jwt = true + requireInternalRequest (service-role bearer).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { readMemoConfig } from "../_shared/discovery/memo-config-read.ts";

serveJson("supabase-edgefunc-get-memo-config", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, callerName } = ctx;

  // Body is unused today, but read it so a malformed POST fails the same way
  // every other EF fails rather than throwing mid-handler.
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  return await readMemoConfig({ admin, callerName });
});
