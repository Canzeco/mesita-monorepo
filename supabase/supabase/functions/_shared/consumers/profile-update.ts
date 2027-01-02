// consumer-profile-update's work past the door and the body read
// (MESITA-5448): the guest's own onboarding details, the consumer row created
// on first call, and the Instagram photo copy.
//
// A guest's hand edits obey Admin › Settings › Places › Edition (MESITA-6908):
// a typed name passes OpenAI's moderation before anything is written, and a
// new profile photo (uploaded by the app straight to consumer-avatars, shown
// nowhere until this save) is read back from the bucket and checked before
// the row points at it. A refused photo is deleted from the bucket.
//
// The row never holds the address the app uploaded to (MESITA-8024): the bytes
// that were read are stored again as `saved-…`, a name no guest can write, so
// nobody can put another picture under a saved photo's address once it is
// deleted.

import { phoneVerified } from "./sign-in-code.ts";
import { photoAskWaitMinutes, photoYesAllowed } from "../social/instagram-photo.ts";
import { failWithRequestId, json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { optString } from "../core/input.ts";
import { claimInstagramPhotoAsk, insertFirstConsumerRow, readAvatarKey, releaseInstagramPhotoAsk, writeConsumer } from "./consumer-doc.ts";
import { consumerSelect, foldInstagram } from "./consumer-instagram.ts";
import { runInBackground } from "../core/background.ts";
import { PHOTO_WIDTHS, savePhotoSizes, sizePath } from "../places/photo-sizes.ts";
import { AVATAR_BUCKET, avatarObjectPath } from "../social/instagram-photo.ts";
import { instagramPictureUrl, storeInstagramPhoto } from "../social/instagram-photo-store.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { type CheckDeps, checkPhoto, checkText, type CheckVerdict, refusalResponse } from "../edition/check.ts";
import { type EditionConfig, GUEST_NAME_CHARS, loadEditionConfig } from "../edition/edition-config.ts";
import { sniffImageType } from "../places/photo-upload.ts";
import { accountDeletedResponse, isDeletedConsumer } from "./delete-history-free.ts";
import {
  buildProfilePatch,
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
  "id, code, full_name, first_name, last_name, sex, birthday, birth_year, phone, avatar_url, avatar_key, use_instagram_photo, instagram_handle_shown, instagram_handle, instagram_followers_count, instagram_verified_at, instagram_proved_at, instagram_synced_at, social_private, instagram_followers_emulated, locale, plan";

/** A second "Use my Instagram photo" within the hour (MESITA-5342). */
function photoTooSoon(wait: number): Response {
  return json({
    ok: false,
    code: "photo_too_soon",
    retry_after_minutes: wait,
    error: `You can use your Instagram photo again in ${wait} min.`,
  }, 429);
}

type UploadedAvatar = { bytes: Uint8Array; mime: string; ext: string };

/** The new avatar's bytes, read back from the bucket; null = unreadable. */
async function readUploadedAvatar(admin: UserRequest["admin"], path: string): Promise<UploadedAvatar | null> {
  const got = await admin.storage.from(AVATAR_BUCKET).download(path);
  if (got.error || !got.data) return null;
  const bytes = new Uint8Array(await got.data.arrayBuffer());
  const type = sniffImageType(bytes);
  return { bytes, mime: type?.mime ?? (got.data.type || "image/jpeg"), ext: type?.ext ?? "jpg" };
}

/** Store the bytes that were read beside the upload, under a name the bucket's
 *  insert policy refuses to guests (MESITA-8024). Null = the store failed. */
async function storeSavedAvatar(
  admin: UserRequest["admin"],
  uploadPath: string,
  photo: UploadedAvatar,
): Promise<string | null> {
  const folder = uploadPath.slice(0, uploadPath.lastIndexOf("/"));
  const path = `${folder}/saved-${Date.now()}-${crypto.randomUUID()}.${photo.ext}`;
  const up = await admin.storage.from(AVATAR_BUCKET).upload(path, photo.bytes, {
    contentType: photo.mime,
    upsert: false,
    cacheControl: "31536000",
  });
  if (!up.error) return path;
  console.error("avatar_store_failed", up.error.message);
  return null;
}

/** Delete avatar objects from the public bucket; a failure is logged. */
async function removeAvatarObjects(admin: UserRequest["admin"], userId: string, paths: string[]): Promise<void> {
  const rm = await admin.storage.from(AVATAR_BUCKET).remove(paths);
  if (rm.error) console.error("avatar_cleanup_failed", JSON.stringify({ consumer_id: userId, orphan_path: paths[0] }));
}

/** What the guest typed, checked and ready to store. */
type TypedFields = {
  firstName: ReturnType<typeof optString>;
  lastName: ReturnType<typeof optString>;
  sex: Extract<ReturnType<typeof parseSex>, { ok: true }>["sex"];
  birthday: Extract<ReturnType<typeof parseBirthday>, { ok: true }>["birthday"];
  birthYear: number | undefined;
  phone: Extract<ReturnType<typeof parseProfilePhone>, { ok: true }>["phone"];
  locale: Extract<ReturnType<typeof parseLocale>, { ok: true }>["locale"];
};
type Refused = { ok: false; response: Response };
const refuse = (response: Response): Refused => ({ ok: false, response });

/** The body's text fields, before any read of the guest's row: the first one
 *  refused answers. The cap on a name is read only by a save that carries a name. */
async function typedFields(
  body: UpdateProfileBody,
  editionNameMax: () => Promise<number>,
): Promise<{ ok: true; fields: TypedFields } | Refused> {
  const removed = removedFieldResponse(body);
  if (removed) return refuse(removed);

  const blocked = notWritableKey(body);
  if (blocked) {
    return refuse(json({
      ok: false,
      code: "field_not_writable",
      error: `${blocked} can't be changed from the app`,
    }, 400));
  }

  // A name, sex or birthday is a string or null: an object or a number is
  // refused, never turned into "[object Object]" (MESITA-6172).
  for (const key of ["first_name", "last_name", "sex", "birthday"] as const) {
    const sent = (body as Record<string, unknown>)[key];
    if (sent !== undefined && sent !== null && typeof sent !== "string") {
      return refuse(json({ ok: false, error: `${key} must be text` }, 400));
    }
  }
  // A name longer than Edition's cap is cut, as it always was at 60.
  const nameMax = body.first_name !== undefined || body.last_name !== undefined
    ? await editionNameMax()
    : GUEST_NAME_CHARS.max;
  const firstName = optString(body.first_name, nameMax);
  const lastName = optString(body.last_name, nameMax);
  const sexRaw = optString(body.sex, 16);
  const birthdayRaw = optString(body.birthday, 32);

  // Either half may be written alone, but never blanked (see parseName).
  const nameRes = parseName(body, firstName, lastName);
  if (!nameRes.ok) return refuse(nameRes.response);

  const sexRes = parseSex(sexRaw);
  if (!sexRes.ok) return refuse(sexRes.response);
  const { sex } = sexRes;

  const birthdayRes = parseBirthday(birthdayRaw);
  if (!birthdayRes.ok) return refuse(birthdayRes.response);
  const { birthday } = birthdayRes;

  // MESITA-4302: birth_year is the age source. Sent directly by the current
  // forms; derived from `birthday` for a client that still sends the date.
  const birthYearRes = parseBirthYear(body.birth_year);
  if (!birthYearRes.ok) return refuse(birthYearRes.response);
  // Null or "" is no year, never a wipe of the stored one (MESITA-6172); a
  // date and a year that disagree are refused.
  if (birthday && birthYearRes.birthYear !== null && Number(birthday.slice(0, 4)) !== birthYearRes.birthYear) {
    return refuse(json({ ok: false, error: "birthday and birth_year don't match" }, 400));
  }
  const birthYear = birthYearRes.birthYear !== null
    ? birthYearRes.birthYear
    : birthday
    ? Number(birthday.slice(0, 4))
    : undefined;

  const phoneRes = parseProfilePhone(body.phone);
  if (!phoneRes.ok) return refuse(phoneRes.response);

  // MESITA-5707: checked here, before the row is read or created, so a
  // refused language writes nothing.
  const localeRes = parseLocale(body.locale);
  if (!localeRes.ok) return refuse(localeRes.response);
  return { ok: true, fields: { firstName, lastName, sex, birthday, birthYear, phone: phoneRes.phone, locale: localeRes.locale } };
}

/** Edition's check of a typed name, then of a new photo (MESITA-6908), before
 *  any write. */
async function checkEdited(
  admin: UserRequest["admin"],
  userId: string,
  typedName: (string | null | undefined)[],
  newAvatarPath: string | null,
  edition: CheckDeps,
): Promise<{ ok: true; newAvatar: UploadedAvatar | null } | Refused> {
  const nameRefused = refusalResponse(
    "text",
    await checkText(admin, { door: "guest-text", userId, placeId: null }, typedName, edition),
  );
  if (nameRefused) return refuse(nameRefused);
  if (!newAvatarPath) return { ok: true, newAvatar: null };
  const newAvatar = await readUploadedAvatar(admin, newAvatarPath);
  // An object that cannot be read counts as a check that could not run.
  const verdict: CheckVerdict = !newAvatar
    ? { outcome: "unavailable", reason: "avatar_unreadable" }
    : edition.config?.check_photos
    ? await checkPhoto(admin, { door: "guest-photo", userId, placeId: null }, newAvatar, edition)
    : { outcome: "pass" };
  const photoRefused = refusalResponse("photo", verdict);
  if (photoRefused) {
    // A flagged photo leaves the public bucket at once.
    if (verdict.outcome === "refused") await removeAvatarObjects(admin, userId, [newAvatarPath]);
    return refuse(photoRefused);
  }
  return { ok: true, newAvatar };
}

/** Once an hour at most (Pato, 2026-12-01, MESITA-5342): each tap asks for a
 *  fresh copy, so a second tap within the wait is refused. The wait is
 *  Edition's setting (MESITA-6925), 60 minutes by default. */
async function claimPhotoHour(
  admin: UserRequest["admin"],
  userId: string,
  previousAsk: string | null,
  gapMs: number,
  copyCanStart: boolean,
): Promise<{ ok: true; claim: Date | null } | Refused> {
  const wait = photoAskWaitMinutes(previousAsk, new Date(), gapMs);
  if (wait > 0) return refuse(photoTooSoon(wait));
  // Stamped only when the copy can start: no key, no copy, no cooldown.
  // MESITA-6597: the stamp is one conditional update, so of a burst of
  // parallel taps exactly one wins the hour and starts the paid read; the
  // rest get the answer a second tap gets.
  if (!copyCanStart) return { ok: true, claim: null };
  const at = new Date();
  const claim = await claimInstagramPhotoAsk(admin, userId, at, gapMs);
  if (!claim.ok) return refuse(failWithRequestId("consumer-profile-update", PROFILE_FAILED, claim.error));
  if (!claim.claimed) return refuse(photoTooSoon(photoAskWaitMinutes(at.toISOString(), at, gapMs)));
  return { ok: true, claim: at };
}

/** The whole update for the signed-in guest; `body` is the parsed JSON. */
export async function updateProfile(
  ctx: UserRequest,
  body: UpdateProfileBody,
  deps: { edition?: CheckDeps } = {},
): Promise<Response> {
  const { env, admin, user } = ctx;
  const userId = user.id;
  // Edition's settings (MESITA-6908, 6925), read at most once a save and only
  // by a save that touches what they govern.
  let editionRead: EditionConfig | undefined = deps.edition?.config;
  const editionConfig = async () => editionRead ??= await loadEditionConfig(admin);

  const typed = await typedFields(body, async () => (await editionConfig()).max_guest_name_chars);
  if (!typed.ok) return typed.response;
  const { fields } = typed;

  // MESITA-6174: the caller's folders in consumer-avatars: the random
  // avatar_key one, and the auth user id one older builds still upload to.
  const avatarFolders = [body.avatar_url !== undefined ? await readAvatarKey(admin, userId) : null, userId];
  const avatarRes = parseAvatarUrl(body.avatar_url, avatarFolders, env.url);
  if (!avatarRes.ok) return avatarRes.response;
  const { avatarUrl } = avatarRes;

  // MESITA-4662: the follower emulator writes only in Stripe test mode (the
  // gate the Stories emulator used, MESITA-4426); Reset to real always works.
  const emulatedRes = parseFollowersEmulated(body.instagram_followers_emulated, !paymentsLivemode());
  if (!emulatedRes.ok) return emulatedRes.response;

  // Ensure a consumer row exists. If not, create it with a generated code so
  // the validator can scan the QR immediately after onboarding.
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
  const refused = privacyRefusal(body, existing.data as SocialStanding | null, fields.birthYear);
  if (refused) return refused;

  // MESITA-6908: the typed name, then the new photo, before any write. The
  // settings are read once for both.
  const avatarUnchanged = typeof avatarUrl === "string" && avatarUrl === existing.data?.avatar_url;
  const newAvatarPath = typeof avatarUrl === "string" && !avatarUnchanged ? avatarObjectPath(avatarUrl, env.url) : null;
  const typedName = [body.first_name !== undefined ? fields.firstName : null, body.last_name !== undefined ? fields.lastName : null];
  const checked = newAvatarPath || typedName.some(Boolean)
    ? await checkEdited(admin, userId, typedName, newAvatarPath, { ...deps.edition, config: await editionConfig() })
    : { ok: true as const, newAvatar: null };
  if (!checked.ok) return checked.response;
  const { newAvatar } = checked;
  if (!existing.data) {
    const first = await insertFirstConsumerRow(admin, userId, user.phone ?? null);
    // A conflict carries on: the row a parallel request made takes the update.
    if (!first.ok && !first.conflict) {
      return failWithRequestId("consumer-profile-update", PROFILE_FAILED, first.error);
    }
  }

  const built = buildProfilePatch(body, {
    ...fields,
    avatarUrl,
    followersEmulated: emulatedRes.followersEmulated,
  });
  if (!built.ok) return built.response;
  const patch = built.patch;
  // The photo the row already holds is not written again (MESITA-8024): a
  // parallel save may have cleared and deleted it since the read.
  if (avatarUnchanged) delete patch.avatar_url;

  // A no never takes the current picture down (Pato, 2026-11-18, MESITA-4349):
  // use_instagram_photo is the guest's yes to a copy at the next DM check
  // (MESITA-5233), and turning it off only stops future copies. A guest who
  // is not surely an adult never says yes: the write is forced to false.
  if (patch.use_instagram_photo === true) {
    const year = fields.birthYear !== undefined ? fields.birthYear : (existing.data?.birth_year as number | null) ?? null;
    if (!photoYesAllowed(year)) patch.use_instagram_photo = false;
  }
  const photoHandle = (existing.data?.instagram_handle as string | null) ?? null;
  const previousAsk = (existing.data?.instagram_photo_asked_at as string | null) ?? null;
  const apifyKey = Deno.env.get("APIFY_KEY")?.trim() ?? "";
  let photoClaim: Date | null = null;
  if (patch.use_instagram_photo === true) {
    if (!photoHandle) return json({ ok: false, code: "no_handle", error: "Add your Instagram first." }, 400);
    const gapMs = (await editionConfig()).instagram_photo_gap_minutes * 60_000;
    const asked = await claimPhotoHour(admin, userId, previousAsk, gapMs, apifyKey !== "");
    if (!asked.ok) return asked.response;
    photoClaim = asked.claim;
  }
  /** A save that failed or threw starts no copy, so it gives its hour back. */
  const releaseHour = async () => {
    if (photoClaim) await releaseInstagramPhotoAsk(admin, userId, photoClaim, previousAsk);
  };

  let update: Awaited<ReturnType<typeof writeConsumer>>;
  let savedPath: string | null = null;
  try {
    if (newAvatarPath && newAvatar) {
      savedPath = await storeSavedAvatar(admin, newAvatarPath, newAvatar);
      if (!savedPath) {
        await releaseHour();
        return failWithRequestId("consumer-profile-update", PROFILE_FAILED, "avatar store failed");
      }
      patch.avatar_url = admin.storage.from(AVATAR_BUCKET).getPublicUrl(savedPath).data.publicUrl;
    }
    update = await writeConsumer(admin, {
      mode: "update",
      id: userId,
      patch,
      select: CONSUMER_PROFILE_SELECT,
    });
  } catch (e) {
    await releaseHour();
    throw e;
  }
  if (!update.ok) await releaseHour();
  // The stored copy stays on a failure: the write may have landed and only its
  // re-read failed, and then the row already points at it.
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

  // A new photo gets the three sizes screens load (MESITA-2966); the upload it
  // was stored from is no longer needed.
  if (newAvatarPath && savedPath) {
    runInBackground(savePhotoSizes(admin, env.url, AVATAR_BUCKET, savedPath));
    runInBackground(removeAvatarObjects(admin, userId, [newAvatarPath]));
  }

  // MESITA-6074: a replaced or cleared avatar is deleted from the public
  // bucket (with its three sizes), so the old URL stops downloading. Only an
  // object in this guest's own folder; the one the saved row now holds stays.
  const savedAvatar = (update.row as { avatar_url?: string | null }).avatar_url ?? null;
  const oldPath = patch.avatar_url !== undefined
    ? replacedAvatarPath(existing.data?.avatar_url as string | null, savedAvatar, avatarFolders, env.url)
    : null;
  if (oldPath) {
    runInBackground(removeAvatarObjects(admin, userId, [oldPath, ...PHOTO_WIDTHS.map((w) => sizePath(oldPath, w))]));
  }

  // "Use my Instagram photo" copies the picture now, verified or not (Pato,
  // 2026-12-01, MESITA-5342: "verifications are not currently supported but
  // still enable use my instagram photo"; the guest ticked "this is my own
  // account" first). Apify reads the public picture in the background; the
  // state line says Using your Instagram photo once it lands.
  if (patch.use_instagram_photo === true && photoHandle && apifyKey && photoClaim) {
    const before = (update.row as { avatar_url?: string | null }).avatar_url ?? null;
    runInBackground((async () => {
      const pic = await instagramPictureUrl(photoHandle, apifyKey);
      // The guest's own tap is a hand edit: the copy is checked (MESITA-6908).
      if (pic) await storeInstagramPhoto({ admin, supabaseUrl: env.url, edition: deps.edition ?? {} }, userId, pic, before);
    })());
  }

  // The saved row replaces the app's cached profile, so it carries the
  // emulator's availability too (MESITA-4662), as get-profile does.
  return json({ ok: true, consumer: { ...update.row, ...socialFields(update.row as unknown as SocialStanding), emulator_available: !paymentsLivemode(), phone_verified: phoneVerified((update.row as { phone?: unknown }).phone, user.phone) } });
}
