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
//                        onboarding: { ever_approved_line }, join }],
//             offered: boolean,
//             flags: { <flag>: boolean }, capabilities: { <name>: boolean },
//             rewards_test_places: [place_id] }
//   rewards_test_places (MESITA-7739): of the places the caller runs (every one, for
//          Mesita staff), those where Rewards works while its switch is off.
//   invite_error: present only when taking the caller's team invites failed
//          (MESITA-6171); the rest of the answer is still true.
//   state: owner | expired | pending | rejected  ("owner" = runs it, live)
//   role:  owner | editor | null  (MESITA-3120; null for a request)
//   onboarding.ever_approved_line (MESITA-5865): the place ever held a credit
//          line approved in the payments mode, ended or not; null when the
//          read failed. The Business menu's Onboard gate, from the first frame.
//   offered (MESITA-7469, MESITA-7554): someone offered them a place; it waits
//          on /places. false when the read failed.
//   join (MESITA-7447): { status: waiting | declined | expired, asked_at } when they asked its owner to join; its state is then
//          pending or rejected.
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
import { ensureConsumer } from "../_shared/consumers/ensure-consumer.ts";
import { listBusinessPlaces } from "../_shared/business/identity.ts";
import { placeOffers } from "../_shared/business/my-places.ts";
import { CAPABILITY_DEFAULTS, readSwitches } from "../_shared/core/capabilities.ts";
import { readFlags } from "../_shared/core/flags.ts";

serveJson("business-identity-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const [{ isSuperAdmin }, consumer, flags, switches] = await Promise.all([
    callerIdentity(admin, user),
    ensureConsumer(admin, user),
    readFlags(admin),
    readSwitches(admin),
  ]);
  if (!consumer.ok) return json({ ok: false, error: consumer.error, code: consumer.code ?? null }, consumer.status);

  const listed = await listBusinessPlaces(admin, user, consumer.consumerId);
  if (listed instanceof Response) return listed;
  const { places, inviteError } = listed;
  const offered = await placeOffers(admin, user.emailLower).then((o) => o.length > 0, (err) => {
    console.error("[business-identity-get] offers:", err instanceof Error ? err.message : err);
    return false;
  });

  return json({
    ok: true,
    email: user.email,
    phone: user.phone,
    isSuperAdmin,
    places,
    offered,
    ...(inviteError ? { invite_error: inviteError } : {}),
    flags,
    // Admin console › Capabilities (MESITA-7700): what Business draws.
    capabilities: switches?.capabilities ?? CAPABILITY_DEFAULTS,
    rewards_test_places: (switches?.rewardsTestPlaces ?? []).filter((id) => isSuperAdmin || places.some((p) => p.place_id === id && p.state === "owner")),
  });
});
