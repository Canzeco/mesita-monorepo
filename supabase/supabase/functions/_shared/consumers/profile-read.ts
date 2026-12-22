// consumer-profile-get's work past the door (MESITA-5448): the caller's
// consumer profile, created on first call, with a canonical member code.

import { phoneVerified } from "./sign-in-code.ts";
import { type SocialFacts, socialLevel, socialLock } from "../social/social-level.ts";
import { failWithRequestId, json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { writeConsumer } from "./consumer-doc.ts";
import { isCanonicalConsumerCode } from "./consumer-doc-patch.ts";
import { consumerSelect, foldInstagram } from "./consumer-instagram.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readInstagramDmConfig } from "../social/instagram-dm.ts";
import { isInstagramCopy, photoCopyEnabled, photoState } from "../social/instagram-photo.ts";
import { accountDeletedResponse, isDeletedConsumer } from "./delete-history-free.ts";
import { readCapabilities } from "../core/capabilities.ts";
import { readFlags } from "../core/flags.ts";

const PROFILE_FAILED = "Couldn't load your profile. Try again.";

function instagramPhotoState(c: Record<string, unknown>, uid: string, supabaseUrl: string) {
  const avatar = (c.avatar_url as string | null) ?? null;
  return photoState({
    // MESITA-5342: the guest's own tap copies through Apify, verified or not,
    // so the button is live while Apify can read; the DM copy keeps its flag.
    live: Boolean(Deno.env.get("APIFY_KEY")?.trim()) || (readInstagramDmConfig() !== null && photoCopyEnabled()),
    usePhoto: c.use_instagram_photo === true,
    avatar: !avatar ? "none" : isInstagramCopy(avatar, uid, supabaseUrl, (c.avatar_key as string | null) ?? null) ? "instagram" : "upload",
    provedAt: (c.instagram_proved_at as string | null) ?? null,
  });
}

/** The caller's profile (lazy create, code repair) and its derived fields. */
export async function readProfile(ctx: UserRequest): Promise<Response> {
  const { admin, user, env } = ctx;
  const userId = user.id;

  const CONSUMER_PROFILE_SELECT =
    "id, code, full_name, first_name, last_name, sex, birthday, birth_year, phone, avatar_url, avatar_key, instagram_handle, instagram_followers_count, instagram_verified_at, instagram_proved_at, instagram_synced_at, use_instagram_photo, instagram_handle_shown, social_private, instagram_followers_emulated, locale, plan, deleted_at";

  // The guest app's flags (MESITA-5734, MESITA-5731), read once beside the
  // row: a failed read reads as off and never fails the profile.
  const flags = readFlags(admin).catch(() => null);
  // Never throws: a failed read is the defaults (MESITA-7700).
  const capabilities = readCapabilities(admin);

  // Read once. If absent, insert with a generated code and re-read.
  const existing = await admin
    .from("consumers")
    .select(consumerSelect(CONSUMER_PROFILE_SELECT))
    .eq("id", userId)
    .maybeSingle();
  if (existing.error) {
    return failWithRequestId("consumer-profile-get", PROFILE_FAILED, existing.error.message);
  }

  // deno-lint-ignore no-explicit-any
  let consumer = foldInstagram(existing.data as Record<string, any> | null, CONSUMER_PROFILE_SELECT);
  if (isDeletedConsumer(consumer)) return accountDeletedResponse();
  if (consumer && "deleted_at" in consumer) {
    delete (consumer as { deleted_at?: unknown }).deleted_at;
  }
  if (!consumer) {
    // Generate a code by calling the SQL helper (race-safe via unique
    // constraint; we retry once on conflict).
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const codeResult = await admin.rpc("consumer_code_generate");
      if (codeResult.error) {
        return failWithRequestId("consumer-profile-get", PROFILE_FAILED, codeResult.error.message);
      }
      const inserted = await writeConsumer(admin, {
        mode: "insert",
        id: userId,
        patch: { code: codeResult.data as string, phone: user.phone ?? null },
        select: CONSUMER_PROFILE_SELECT,
      });
      if (inserted.ok) {
        consumer = inserted.row as typeof consumer;
        break;
      }
      // Unique-violation on code → retry. Anything else: bail out.
      if (inserted.code !== "23505") {
        return failWithRequestId("consumer-profile-get", PROFILE_FAILED, inserted.error);
      }
    }
    if (!consumer) {
      return failWithRequestId("consumer-profile-get", PROFILE_FAILED, "Couldn't assign a unique code");
    }
  } else if (!consumer.code || !isCanonicalConsumerCode(consumer.code)) {
    // Missing or legacy alphanumeric code → allocate next sequential 8-digit code.
    const codeResult = await admin.rpc("consumer_code_generate");
    if (codeResult.error) {
      return failWithRequestId("consumer-profile-get", PROFILE_FAILED, codeResult.error.message);
    }
    const updated = await writeConsumer(admin, {
      mode: "update",
      id: userId,
      patch: { code: codeResult.data as string },
      select: CONSUMER_PROFILE_SELECT,
    });
    if (!updated.ok) {
      return failWithRequestId("consumer-profile-get", PROFILE_FAILED, updated.error);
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
    // MESITA-5734: the flags the guest app reads, beside the row (not on
    // it, so a profile write's answer never drops them). guest_language:
    // the app follows the guest's language and Settings has a Language row.
    // realtime (MESITA-5731): the web shell opens the guest's one Realtime
    // channel; off, it opens nothing.
    flags: await flags.then((f) => ({
      guest_language: f?.guest_language === true,
      realtime: f?.realtime === true,
    })),
    // Admin console › Capabilities (MESITA-7700): the products Mesita offers
    // now. The app hides a product that is off; the doors refuse it.
    capabilities: await capabilities,
  });
}
