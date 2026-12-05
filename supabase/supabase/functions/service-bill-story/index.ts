// Supabase Edge Function — service-bill-story
//
// MESITA-5960 (split from MESITA-5073): the waiter's "Posted a Story" tick on
// a closed bill's Receipt. Behind the flag `story_reward`, which ships off.
// The guest shows a public Story that tags the place; the waiter is the
// check. The scan token is checked first, like every service door, and only
// then the flag. A scan token is no proof of a waiter (a guest can mint one),
// so the database pays only the phone that sent this bill, on a bill a
// waiter's code handled. pay_bill_story_reward writes the place's Story Reward as a
// credit landing 3 hours after the bill closed, once per bill and once per
// guest per place per day, within the place's credit lines.
//
// Body: { bill_id, place_id, staff_token }
// Response: { ok: true, outcome: rewarded | already, story: { state: "done", amount_cents, available_at } }
//   400 bad_request · 403 scan_needed | not_this_phone · 404 gone | not_available (the flag is
//   off) · 409 code_needed | not_paid | too_late | reward_off | currency_unsupported |
//   already_today | no_room · 500 (the flag or the bill could not be read)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { billStoryDoor } from "../_shared/bills/story-reward.ts";

serveJson("service-bill-story", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const r = await billStoryDoor(admin, env.serviceKey, bodyRes.body, Date.now());
    return json(r.body, r.status);
  } catch (err) {
    return failWithRequestId("service-bill-story", "Couldn't save the Story. Try again.", err);
  }
});
