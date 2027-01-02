// consumer-profile-get's work past the door (MESITA-5448): the caller's
// consumer profile, created on first call, with a canonical member code.

import { phoneVerified } from "./sign-in-code.ts";
import { type SocialFacts, socialLevel, socialLock } from "../social/social-level.ts";
import { failWithRequestId, json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { insertFirstConsumerRow, writeConsumer } from "./consumer-doc.ts";
import { isCanonicalConsumerCode } from "./consumer-doc-patch.ts";
import { accountDeletedResponse, isDeletedConsumer } from "./delete-history-free.ts";
import { CAPABILITIES } from "../core/capabilities.ts";
import { readFlags } from "../core/flags.ts";

const PROFILE_FAILED = "Couldn't load your profile. Try again.";

/** The caller's profile (lazy create, code repair) and its derived fields. */
export async function readProfile(ctx: UserRequest): Promise<Response> {
  const { admin, user } = ctx;
  const userId = user.id;

  const CONSUMER_PROFILE_SELECT =
    "id, code, full_name, first_name, last_name, sex, birthday, birth_year, phone, avatar_url, avatar_key, social_private, locale, plan, deleted_at";

  // The guest app's flags (MESITA-5734, MESITA-5731), read once beside the
  // row: a failed read reads as off and never fails the profile.
  const flags = readFlags(admin).catch(() => null);

  // Read once. If absent, insert with a generated code and re-read.
  const existing = await admin
    .from("consumers")
    .select(CONSUMER_PROFILE_SELECT)
    .eq("id", userId)
    .maybeSingle();
  if (existing.error) {
    return failWithRequestId("consumer-profile-get", PROFILE_FAILED, existing.error.message);
  }

  // deno-lint-ignore no-explicit-any
  let consumer = existing.data as unknown as Record<string, any> | null;
  if (isDeletedConsumer(consumer)) return accountDeletedResponse();
  if (consumer && "deleted_at" in consumer) {
    delete (consumer as { deleted_at?: unknown }).deleted_at;
  }
  if (!consumer) {
    const first = await insertFirstConsumerRow(admin, userId, user.phone ?? null, CONSUMER_PROFILE_SELECT);
    if (!first.ok) {
      return failWithRequestId(
        "consumer-profile-get",
        PROFILE_FAILED,
        first.conflict ? "Couldn't assign a unique code" : first.error,
      );
    }
    consumer = first.row as typeof consumer;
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

  return json({
    ok: true,
    consumer: {
      ...rest,
      // MESITA-4850: the privacy level and why it is locked, if it is.
      social_level: socialLevel(rest as unknown as SocialFacts),
      social_lock: socialLock((rest as { birth_year?: number | null }).birth_year),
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
    // For installed builds, which still read it (MESITA-8177).
    capabilities: CAPABILITIES,
  });
}
