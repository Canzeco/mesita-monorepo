// Supabase Edge Function — consumer-web-get-profile
//
// Authenticated. Returns the caller's consumer profile, creating it on first
// call (with sequential 8-digit `code` 0000-0000 for validators / support)
// and returning the consumer profile.
//
// Self-contained: verifies the JWT, does its own DB read/upsert through the
// service role, never calls another Edge Function.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { phoneVerified } from "../_shared/consumers/sign-in-code.ts";
import { type SocialFacts, socialLevel, socialLock } from "../_shared/social/social-level.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isCanonicalConsumerCode, writeConsumer } from "../_shared/consumers/consumer-doc.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { readInstagramDmConfig } from "../_shared/social/instagram-dm.ts";
import { isInstagramCopy, photoCopyEnabled, photoState } from "../_shared/social/instagram-photo.ts";

function instagramPhotoState(c: Record<string, unknown>, uid: string, supabaseUrl: string) {
  const avatar = (c.avatar_url as string | null) ?? null;
  return photoState({
    // MESITA-5342: the guest's own tap copies through Apify, verified or not,
    // so the button is live while Apify can read; the DM copy keeps its flag.
    live: Boolean(Deno.env.get("APIFY_KEY")?.trim()) || (readInstagramDmConfig() !== null && photoCopyEnabled()),
    usePhoto: c.use_instagram_photo === true,
    avatar: !avatar ? "none" : isInstagramCopy(avatar, uid, supabaseUrl) ? "instagram" : "upload",
    provedAt: (c.instagram_proved_at as string | null) ?? null,
  });
}
import {
  accountDeletedResponse,
  isDeletedConsumer,
} from "../_shared/consumers/delete-history-free.ts";

serveJson("consumer-web-get-profile", async (req) => {
  const ctx = await requireConsumerRequest(req, { methods: ["GET", "POST"], suspendedOk: true });
  if (ctx instanceof Response) return ctx;
  const { admin, user, env } = ctx;
  const userId = user.id;

  const CONSUMER_PROFILE_SELECT =
    "id, code, full_name, first_name, last_name, sex, birthday, birth_year, phone, avatar_url, instagram_handle, instagram_followers_count, instagram_verified_at, instagram_proved_at, instagram_synced_at, use_instagram_photo, instagram_handle_shown, social_private, instagram_followers_emulated, plan, deleted_at";

  // Read once. If absent, insert with a generated code and re-read.
  const existing = await admin
    .from("consumers")
    .select(CONSUMER_PROFILE_SELECT)
    .eq("id", userId)
    .maybeSingle();
  if (existing.error) {
    return json({ ok: false, error: `consumer_read: ${existing.error.message}` }, 500);
  }

  let consumer = existing.data;
  if (isDeletedConsumer(consumer)) return accountDeletedResponse();
  if (consumer && "deleted_at" in consumer) {
    delete (consumer as { deleted_at?: unknown }).deleted_at;
  }
  if (!consumer) {
    // Generate a code by calling the SQL helper (race-safe via unique
    // constraint; we retry once on conflict).
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const codeResult = await admin.rpc("generate_consumer_code");
      if (codeResult.error) {
        return json({ ok: false, error: `code_gen: ${codeResult.error.message}` }, 500);
      }
      const inserted = await writeConsumer(admin, {
        mode: "insert",
        id: userId,
        patch: { code: codeResult.data as string },
        select: CONSUMER_PROFILE_SELECT,
      });
      if (inserted.ok) {
        consumer = inserted.row as typeof consumer;
        break;
      }
      // Unique-violation on code → retry. Anything else: bail out.
      if (inserted.code !== "23505") {
        return json({ ok: false, error: `consumer_create: ${inserted.error}` }, 500);
      }
    }
    if (!consumer) {
      return json({ ok: false, error: "Could not assign a unique code" }, 500);
    }
  } else if (!consumer.code || !isCanonicalConsumerCode(consumer.code)) {
    // Missing or legacy alphanumeric code → allocate next sequential 8-digit code.
    const codeResult = await admin.rpc("generate_consumer_code");
    if (codeResult.error) {
      return json({ ok: false, error: `code_gen: ${codeResult.error.message}` }, 500);
    }
    const updated = await writeConsumer(admin, {
      mode: "update",
      id: userId,
      patch: { code: codeResult.data as string },
      select: CONSUMER_PROFILE_SELECT,
    });
    if (!updated.ok) {
      return json({ ok: false, error: `consumer_code_set: ${updated.error}` }, 500);
    }
    consumer = updated.row as typeof consumer;
  }

  const rest = consumer;

  // MESITA-4662: Me › Instagram shows the follower emulator in Stripe test
  // mode only.
  const livemode = paymentsLivemode();
  return json({
    ok: true,
    consumer: {
      ...rest,
      // MESITA-4850: the privacy level and why it is locked, if it is.
      social_level: socialLevel(rest as unknown as SocialFacts),
      social_lock: socialLock((rest as { birth_year?: number | null }).birth_year),
      emulator_available: !livemode,
      // MESITA-5233: what the photo switch says (one table, web and phone).
      instagram_photo_state: instagramPhotoState(rest as Record<string, unknown>, user.id, env.url),
      // MESITA-5295: Verified = the Auth account's number (an SMS code typed).
      phone_verified: phoneVerified((rest as { phone?: unknown }).phone, user.phone),
    },
  });
});

