// Supabase Edge Function — consumer-web-update-profile
//
// Authenticated. The consumer writes their own onboarding details (name, sex,
// birthday, avatar). Auto-creates the consumer row on first call so
// onboarding works even if the user hasn't hit /qr yet to trigger
// consumer-web-get-profile's lazy create.
//
// Self-contained: the consumer door verifies the JWT; own DB writes via the service role.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { phoneVerified } from "../_shared/consumers/sign-in-code.ts";
import { photoAskWaitMinutes, photoYesAllowed } from "../_shared/social/instagram-photo.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { clean } from "../_shared/core/input.ts";
import { writeConsumer } from "../_shared/consumers/consumer-doc.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { savePhotoSizes } from "../_shared/places/photo-sizes.ts";
import { instagramPictureUrl, storeInstagramPhoto } from "../_shared/social/instagram-photo-store.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { accountDeletedResponse, isDeletedConsumer } from "../_shared/consumers/delete-history-free.ts";
import {
  buildProfilePatch,
  AVATAR_BUCKET,
  parseAvatarUrl,
  parseBirthday,
  parseBirthYear,
  parseFollowersEmulated,
  parseName,
  parseProfilePhone,
  parseSex,
  type UpdateProfileBody,
  notWritableKey,
  privacyRefusal,
  type SocialStanding,
  socialFields,
  removedFieldResponse,
} from "./update-profile-fields.ts";

const CONSUMER_PROFILE_SELECT =
  "id, code, full_name, first_name, last_name, sex, birthday, birth_year, phone, avatar_url, use_instagram_photo, instagram_handle_shown, instagram_handle, instagram_followers_count, instagram_verified_at, instagram_proved_at, instagram_synced_at, social_private, instagram_followers_emulated, plan";

serveJson("consumer-web-update-profile", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;
  const userId = user.id;

  const bodyRes = await readJson<UpdateProfileBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const removed = removedFieldResponse(body);
  if (removed) return removed;

  const blocked = notWritableKey(body);
  if (blocked) {
    return json({
      ok: false,
      code: "field_not_writable",
      error: `${blocked} can't be changed from the app`,
    }, 400);
  }

  const firstName = clean(body.first_name, 60);
  const lastName = clean(body.last_name, 60);
  const sexRaw = clean(body.sex, 16);
  const birthdayRaw = clean(body.birthday, 32);

  // Either half may be written alone, but never blanked (see parseName).
  const nameRes = parseName(body, firstName, lastName);
  if (!nameRes.ok) return nameRes.response;

  const sexRes = parseSex(sexRaw);
  if (!sexRes.ok) return sexRes.response;
  const { sex } = sexRes;

  const birthdayRes = parseBirthday(birthdayRaw);
  if (!birthdayRes.ok) return birthdayRes.response;
  const { birthday } = birthdayRes;

  // MESITA-4302: birth_year is the age source. Sent directly by the current
  // forms; derived from `birthday` for a client that still sends the date.
  const birthYearRes = parseBirthYear(body.birth_year);
  if (!birthYearRes.ok) return birthYearRes.response;
  const birthYear = body.birth_year !== undefined
    ? birthYearRes.birthYear
    : birthday
    ? Number(birthday.slice(0, 4))
    : undefined;

  const phoneRes = parseProfilePhone(body.phone);
  if (!phoneRes.ok) return phoneRes.response;

  const avatarRes = parseAvatarUrl(body.avatar_url, userId, env.url);
  if (!avatarRes.ok) return avatarRes.response;
  const { avatarUrl } = avatarRes;

  // MESITA-4662: the follower emulator writes only in Stripe test mode (the
  // gate the Stories emulator used, MESITA-4426); Reset to real always works.
  const emulatedRes = parseFollowersEmulated(body.instagram_followers_emulated, !paymentsLivemode());
  if (!emulatedRes.ok) return emulatedRes.response;

  // Ensure a consumer row exists. If not, create it with a generated code so
  // the validator can scan the QR immediately after onboarding.
  // first_name/last_name ride along because full_name is derived from BOTH
  // and a caller may send only one of them (MESITA-1806).
  const existing = await admin
    .from("consumers")
    .select("id, code, deleted_at, first_name, last_name, avatar_url, birth_year, social_private, instagram_handle, instagram_verified_at, instagram_handle_shown, instagram_photo_asked_at")
    .eq("id", userId)
    .maybeSingle();
  if (existing.error) {
    return json({ ok: false, error: `consumer_read: ${existing.error.message}` }, 500);
  }
  if (isDeletedConsumer(existing.data)) return accountDeletedResponse();
  const refused = privacyRefusal(body, existing.data as SocialStanding | null, birthYear);
  if (refused) return refused;
  if (!existing.data) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const codeResult = await admin.rpc("generate_consumer_code");
      if (codeResult.error) {
        return json({ ok: false, error: `code_gen: ${codeResult.error.message}` }, 500);
      }
      const inserted = await writeConsumer(admin, {
        mode: "insert",
        id: userId,
        patch: { code: codeResult.data as string },
      });
      if (inserted.ok) break;
      if (inserted.code !== "23505") {
        return json({ ok: false, error: `consumer_create: ${inserted.error}` }, 500);
      }
    }
  }

  // full_name is the MERGED join, not the join of what this request carried:
  // onboarding sends first_name alone and the reservation sheet sends
  // last_name alone, so joining only the body would blank the other half on
  // the exact write that is supposed to complete the booking name. An absent
  // half falls back to what is already stored (null on a row created above).
  const storedFirst = (existing.data?.first_name as string | null) ?? null;
  const storedLast = (existing.data?.last_name as string | null) ?? null;
  const mergedFirst = body.first_name !== undefined ? firstName : storedFirst;
  const mergedLast = body.last_name !== undefined ? lastName : storedLast;
  const fullName = [mergedFirst, mergedLast].filter(Boolean).join(" ") || null;

  const built = buildProfilePatch(body, {
    firstName,
    lastName,
    fullName,
    sex,
    birthday,
    birthYear,
    avatarUrl,
    followersEmulated: emulatedRes.followersEmulated,
    phone: phoneRes.phone,
  });
  if (!built.ok) return built.response;
  const patch = built.patch;

  // A no never takes the current picture down (Pato, 2026-11-18, MESITA-4349):
  // use_instagram_photo is the guest's yes to a copy at the next DM check
  // (MESITA-5233), and turning it off only stops future copies. A guest who
  // is not surely an adult never says yes: the write is forced to false.
  if (patch.use_instagram_photo === true) {
    const year = birthYear !== undefined ? birthYear : (existing.data?.birth_year as number | null) ?? null;
    if (!photoYesAllowed(year)) patch.use_instagram_photo = false;
  }
  // Once an hour at most (Pato, 2026-12-01, MESITA-5342): each tap asks for a
  // fresh copy, so a second tap within 60 minutes is refused.
  const photoHandle = (existing.data?.instagram_handle as string | null) ?? null;
  if (patch.use_instagram_photo === true && !photoHandle) {
    return json({ ok: false, code: "no_handle", error: "Add your Instagram first." }, 400);
  }
  if (patch.use_instagram_photo === true) {
    const wait = photoAskWaitMinutes(existing.data?.instagram_photo_asked_at as string | null);
    if (wait > 0) {
      return json({
        ok: false,
        code: "photo_too_soon",
        retry_after_minutes: wait,
        error: `You can use your Instagram photo again in ${wait} min.`,
      }, 429);
    }
    patch.instagram_photo_asked_at = new Date().toISOString();
  }

  const update = await writeConsumer(admin, {
    mode: "update",
    id: userId,
    patch,
    select: CONSUMER_PROFILE_SELECT,
  });
  // MESITA-4858: another account verified this handle; a typed one never shows.
  if (!update.ok && update.error.includes("handle_proved_elsewhere")) {
    return json({
      ok: false,
      code: "handle_taken",
      error: "Another Mesita account verified this Instagram. Verify it to show it.",
    }, 409);
  }
  if (!update.ok) {
    return json({ ok: false, error: `consumer_update: ${update.error}` }, 500);
  }

  // A new upload gets the three sizes screens load (MESITA-2966).
  if (typeof avatarUrl === "string" && avatarUrl !== existing.data?.avatar_url) {
    const base = env.url.replace(/\/+$/, "");
    const path = avatarUrl.slice(`${base}/storage/v1/object/public/${AVATAR_BUCKET}/`.length);
    runInBackground(savePhotoSizes(admin, env.url, AVATAR_BUCKET, path));
  }

  // "Use my Instagram photo" copies the picture now, verified or not (Pato,
  // 2026-12-01, MESITA-5342: "verifications are not currently supported but
  // still enable use my instagram photo"; the guest ticked "this is my own
  // account" first). Apify reads the public picture in the background; the
  // state line says Using your Instagram photo once it lands.
  const apifyKey = Deno.env.get("APIFY_KEY")?.trim() ?? "";
  if (patch.use_instagram_photo === true && photoHandle && apifyKey) {
    const before = (update.row as { avatar_url?: string | null }).avatar_url ?? null;
    runInBackground((async () => {
      const pic = await instagramPictureUrl(photoHandle, apifyKey);
      if (pic) await storeInstagramPhoto({ admin, supabaseUrl: env.url }, userId, pic, before);
    })());
  }

  // The saved row replaces the app's cached profile, so it carries the
  // emulator's availability too (MESITA-4662), as get-profile does.
  return json({ ok: true, consumer: { ...update.row, ...socialFields(update.row as unknown as SocialStanding), emulator_available: !paymentsLivemode(), phone_verified: phoneVerified((update.row as { phone?: unknown }).phone, user.phone) } });
});
