// Supabase Edge Function — business-identity-get
//
// MESITA-3103. Who the signed-in caller is to the Business app: email, phone,
// whether they are a super-admin, and every place they run or asked to run.
// First call creates their consumers row (an owner is a guest with a phone),
// exactly as consumer-phone-signin does.
//
// Body: {}
// Response: { ok: true, email, phone, isSuperAdmin,
//             places: [{ place_id, name, photo, state, role, method, expires_at, decision_note,
//                        onboarding: { ever_approved_line }, organization_id, join }],
//             organizations: [{ id, name, owner, logo_url, offered }] | null,
//             flags: { <flag>: boolean } }
//   invite_error: present only when taking the caller's team invites failed
//          (MESITA-6171); the rest of the answer is still true.
//   state: owner | expired | pending | rejected  ("owner" = runs it, live)
//   role:  owner | editor | null  (MESITA-3120; null for a request)
//   onboarding.ever_approved_line (MESITA-5865): the place ever held a credit
//          line approved in the payments mode, ended or not; null when the
//          read failed. The Business menu's Onboard gate, from the first frame.
//   organizations (MESITA-7443): the ones the caller owns, and the ones that
//          hold a place they can open; each place's organization_id is null in
//          none. null when the read failed: the console then asks nothing.
//   join (MESITA-7447): { status: waiting | declined | expired, organization,
//          asked_at } when they asked its owner to join; its state is then
//          pending or rejected. `offered`: that organization was offered to them.
//   flags: every feature flag's state (MESITA-5537), read on each call. The
//          Business app shows unfinished work only where its flag is true;
//          it never decides one itself.
//
// Every call first takes the caller's open team invites (place_invite_accept,
// MESITA-3120): an email the owner invited lands as an editor on sign-in.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { callerIdentity } from "../_shared/core/identity.ts";
import { ensureConsumer } from "../_shared/business/business-request.ts";
import { listBusinessPlaces } from "../_shared/business/identity.ts";
import { listOrganizations } from "../_shared/business/organizations.ts";
import { readFlags } from "../_shared/core/flags.ts";

serveJson("business-identity-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const [{ isSuperAdmin }, consumer, flags] = await Promise.all([
    callerIdentity(admin, user),
    ensureConsumer(admin, user),
    readFlags(admin),
  ]);
  if (!consumer.ok) return json({ ok: false, error: consumer.error, code: consumer.code ?? null }, consumer.status);

  const listed = await listBusinessPlaces(admin, user, consumer.consumerId);
  if (listed instanceof Response) return listed;
  const { places, inviteError } = listed;
  const held = await listOrganizations(admin, user.id, places.filter((p) => p.state === "owner").map((p) => p.place_id)).catch((err) => {
    console.error("[business-identity-get] organizations:", err instanceof Error ? err.message : err);
    return null;
  });

  return json({
    ok: true,
    email: user.email,
    phone: user.phone,
    isSuperAdmin,
    places: places.map((p) => ({ ...p, organization_id: held?.byPlace.get(p.place_id) ?? null })),
    organizations: held?.organizations ?? null,
    ...(inviteError ? { invite_error: inviteError } : {}),
    flags,
  });
});
