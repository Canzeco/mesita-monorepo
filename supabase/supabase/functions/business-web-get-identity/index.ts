// Supabase Edge Function — business-web-get-identity
//
// MESITA-3103. Who the signed-in caller is to the Business app: email, phone,
// whether they are a super-admin, and every place they run or asked to run.
// First call creates their consumers row (an owner is a guest with a phone),
// exactly as consumer-web-signin-phone does.
//
// Body: {}
// Response: { ok: true, email, phone, isSuperAdmin, hasAccount,
//             places: [{ place_id, name, photo, state, role, method, expires_at, decision_note }] }
//   state: owner | expired | pending | rejected  ("owner" = runs it, live)
//   role:  owner | editor | null  (MESITA-3120; null for a request)
//
// Every call first takes the caller's open team invites (place_invite_accept,
// MESITA-3120): an email the owner invited lands as an editor on sign-in.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { callerIdentity } from "../_shared/core/identity.ts";
import { ensureConsumer } from "../_shared/business/business-request.ts";
import { listBusinessPlaces } from "../_shared/business/identity.ts";

serveJson("business-web-get-identity", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const [{ isSuperAdmin }, consumer] = await Promise.all([callerIdentity(admin, user), ensureConsumer(admin, user)]);
  if (!consumer.ok) return json({ ok: false, error: consumer.error, code: consumer.code ?? null }, consumer.status);

  const places = await listBusinessPlaces(admin, user, consumer.consumerId);
  if (places instanceof Response) return places;

  return json({
    ok: true,
    email: user.email,
    phone: user.phone,
    isSuperAdmin,
    hasAccount: consumer.consumerId !== null,
    places,
  });
});
