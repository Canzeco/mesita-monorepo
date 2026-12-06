// consumer-profile-update's work past the door and the body read
// (MESITA-5448): the guest's own onboarding details, the consumer row created
// on first call, and the Instagram photo copy.

import { phoneVerified } from "./sign-in-code.ts";
import { photoAskWaitMinutes, photoYesAllowed } from "../social/instagram-photo.ts";
import { failWithRequestId, json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { optString } from "../core/input.ts";
import { writeConsumer } from "./consumer-doc.ts";
import { consumerSelect, foldInstagram } from "./consumer-instagram.ts";
import { runInBackground } from "../core/background.ts";
import { PHOTO_WIDTHS, savePhotoSizes, sizePath } from "../places/photo-sizes.ts";
import { instagramPictureUrl, storeInstagramPhoto } from "../social/instagram-photo-store.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { accountDeletedResponse, isDeletedConsumer } from "./delete-history-free.ts";
import {
  buildProfilePatch,
  AVATAR_BUCKET,
  parseAvatarUrl,
  parseBirthday,
  parseBirthYear,
  parseFollowersEmulated,
  parseLocale,
  parseName,
  parseProfilePhone,
  replacedAvatarPath,
  parseSex,
  type UpdateProfileBody,
  notWritableKey,
  privacyRefusal,
  type SocialStanding,
  socialFields,
  removedFieldResponse,
} from "./update-profile-fields.ts";

const PROFILE_FAILED = "Couldn't save your profile. Try again.";

const EXISTING_SELECT =
  "id, code, deleted_at, first_name, last_name, avatar_url, birth_year, social_private, instagram_handle, instagram_verified_at, instagram_handle_shown, instagram_photo_asked_at";

const CONSUMER_PROFILE_SELECT =
  "id, code, full_name, first_name, last_name, sex, birthday, birth_year, phone, avatar_url, use_instagram_photo, instagram_handle_shown, instagram_handle, instagram_followers_count, instagram_verified_at, instagram_proved_at, instagram_synced_at, social_private, instagram_followers_emulated, locale, plan";

/** The whole update for the signed-in guest; `body` is the parsed JSON. */
export async function updateProfile(ctx: UserRequest, body: UpdateProfileBody): Promise<Response> {
  const { env, admin, user } = ctx;
  const userId = user.id;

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

  // A name, sex or birthday is a string or null: an object or a number is
  // refused, never turned into "[object Object]" (MESITA-6172).
  for (const key of ["first_name", "last_name", "sex", "birthday"] as const) {
    const sent = (body as Record<string, unknown>)[key];
    if (sent !== undefined && sent !== null && typeof sent !== "string") {
      return json({ ok: false, error: `${key} must be text` }, 400);
    }
  }
  const firstName = optString(body.first_name, 60);
  const lastName = optString(body.last_name, 60);
  const sexRaw = optString(body.sex, 16);
  const birthdayRaw = optString(body.birthday, 32);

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
  // Null or "" is no year, never a wipe of the stored one (MESITA-6172); a
  // date and a year that disagree are refused.
  if (birthday && birthYearRes.birthYear !== null && Number(birthday.slice(0, 4)) !== birthYearRes.birthYear) {
    return json({ ok: false, error: "birthday and birth_year don't match" }, 400);
  }
  const birthYear = birthYearRes.birthYear !== null
    ? birthYearRes.birthYear
    : birthday
    ? Number(birthday.slice(0, 4))
    : undefined;

  const phoneRes = parseProfilePhone(body.phone);
  if (!phoneRes.ok) return phoneRes.response;

  // MESITA-5707: checked here, before the row is read or created, so a
  // refused language writes nothing.
  const localeRes = parseLocale(body.locale);
  if (!localeRes.ok) return localeRes.response;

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
  const read = await admin
    .from("consumers")
    .select(consumerSelect(EXISTING_SELECT))
    .eq("id", userId)
    .maybeSingle();
  const existing = { error: read.error, data: foldInstagram(read.data as Record<string, unknown> | null, EXISTING_SELECT) };
  if (existing.error) {
    return failWithRequestId("consumer-profile-update", PROFILE_FAILED, existing.error.message);
  }
  if (isDeletedConsumer(existing.data)) return accountDeletedResponse();
  const refused = privacyRefusal(body, existing.data as SocialStanding | null, birthYear);
  if (refused) return refused;
  if (!existing.data) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const codeResult = await admin.rpc("consumer_code_generate");
      if (codeResult.error) {
        return failWithRequestId("consumer-profile-update", PROFILE_FAILED, codeResult.error.message);
      }
      const inserted = await writeConsumer(admin, {
        mode: "insert",
        id: userId,
        patch: { code: codeResult.data as string, phone: user.phone ?? null },
      });
      if (inserted.ok) break;
      if (inserted.code !== "23505") {
        return failWithRequestId("consumer-profile-update", PROFILE_FAILED, inserted.error);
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
    locale: localeRes.locale,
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
  const apifyKey = Deno.env.get("APIFY_KEY")?.trim() ?? "";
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
    // Stamped only when the copy below can start: no key, no copy, no cooldown.
    if (apifyKey) patch.instagram_photo_asked_at = new Date().toISOString();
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
    return failWithRequestId("consumer-profile-update", PROFILE_FAILED, update.error);
  }

  // A new upload gets the three sizes screens load (MESITA-2966).
  if (typeof avatarUrl === "string" && avatarUrl !== existing.data?.avatar_url) {
    const base = env.url.replace(/\/+$/, "");
    const path = avatarUrl.slice(`${base}/storage/v1/object/public/${AVATAR_BUCKET}/`.length);
    runInBackground(savePhotoSizes(admin, env.url, AVATAR_BUCKET, path));
  }

  // MESITA-6074: a replaced or cleared avatar is deleted from the public
  // bucket (with its three sizes), so the old URL stops downloading. Only an
  // object in this guest's own folder; the one the saved row now holds stays.
  const savedAvatar = (update.row as { avatar_url?: string | null }).avatar_url ?? null;
  const oldPath = patch.avatar_url !== undefined
    ? replacedAvatarPath(existing.data?.avatar_url as string | null, savedAvatar, userId, env.url)
    : null;
  if (oldPath) {
    runInBackground((async () => {
      const rm = await admin.storage.from(AVATAR_BUCKET).remove([oldPath, ...PHOTO_WIDTHS.map((w) => sizePath(oldPath, w))]);
      if (rm.error) console.error("avatar_cleanup_failed", JSON.stringify({ consumer_id: userId, orphan_path: oldPath }));
    })());
  }

  // "Use my Instagram photo" copies the picture now, verified or not (Pato,
  // 2026-12-01, MESITA-5342: "verifications are not currently supported but
  // still enable use my instagram photo"; the guest ticked "this is my own
  // account" first). Apify reads the public picture in the background; the
  // state line says Using your Instagram photo once it lands.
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
}
