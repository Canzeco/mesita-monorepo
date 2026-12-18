// One profile save (MESITA-3103): business-place-update (whoever runs the
// place, or a super-admin) runs it; the "admin" actor is a super-admin through
// that same EF. One validation, one write to the place's tables, pins,
// operator-field marks, embedding refresh and ledger row. The profile is read
// back through readPlaces, which joins the five place tables.
//
// A hand save obeys Admin › Settings › Places › Edition (MESITA-6908): the
// gallery holds at most its number of photos, and the text a person typed
// (the Presentation, the menu names) passes OpenAI's moderation before
// anything is written. This is the only place save that runs the check;
// Create, Enrich and the Updation levels write through their own paths.
//
// It does not Sync. Sync is the Reviews header and the enrichment draft, through
// one core (place-update-apply.test.ts pins it).
//
// An OWNER may write only OWNER_WRITABLE_FIELDS: the profile a guest reads,
// plus the Reservations switch and phone (MESITA-4137). Prepayments stay
// the operator's; any other key in an owner's body is refused whole with
// `not_owner_field`, never silently dropped.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { anonymousReviews } from "./anonymous-reviews.ts";
import { PLACE_PROFILE_COLUMNS } from "./place-columns.ts";
import { writePlace } from "./place-doc.ts";
import type { ProfilePatch } from "./place-row-shape.ts";
import { fetchPlaceFamilies } from "./categories.ts";
import { resolveStoredFamily } from "./profile-family.ts";
import { reviewsOwnedBodyKey as reviewsTileKeyInBody } from "../enrich/review-sources.ts";
import { queuePlaceEmbeddingsOnUpdate, updateTouchesEmbeddingInputs } from "./place-embeddings.ts";
import { loadEnrichmentTriggers, subprocessesFor } from "../enrich/enrich-triggers.ts";
import { persistBusinessFieldPins } from "./field-correction-writer.ts";
import { markOperatorFields, operatorFieldsInPatch } from "./operator-fields.ts";
import { recordAdminOperatorEvent } from "./admin-operator-events.ts";
import { buildPlaceUpdate, READ_ONLY_FIELDS, type UpdateBody } from "./place-update.ts";
import { firstForeignPhoto, typedProfileText } from "./place-media-update.ts";
import { type CheckDeps, checkText, refusalResponse } from "../edition/check.ts";
import { loadEditionConfig, placeEditLimits } from "../edition/edition-config.ts";
import { readPlaces } from "./place-read.ts";

type PlaceUpdateActor = "admin" | "owner";

/** What the place's owner edits: the profile guests read. */
export const OWNER_WRITABLE_FIELDS = [
  "description",
  "hours",
  "phone",
  "website_url",
  "instagram_url",
  "facebook_url",
  "whatsapp_url",
  "opentable_url",
  "uber_eats_url",
  "tags",
  "family_keys",
  "menu_pdf_url",
  "menu_pdf_name",
  "products",
  // The gallery, hero first (MESITA-3504): only what the place already
  // shows or uploaded itself (firstForeignPhoto).
  "photos",
  // The round profile picture (MESITA-3528): same guard as photos.
  "profile_photo",
  // Basics' Reset hands an edited field back to Enrich; an owner may undo
  // their own edit.
  "reset_fields",
  // Business › Reservations (MESITA-4137): the owner turns the switch and
  // sets the number the Reservationist dials. Phone shape stays
  // reservationPhone in buildPlaceUpdate.
  "reservations_enabled",
  "reservation_target",
] as const;

// "name" is accepted and dropped (MESITA-6669): an older phone build may send it.
const OWNER_KEYS: ReadonlySet<string> = new Set(["id", "name", ...OWNER_WRITABLE_FIELDS]);

/** The first key an owner may not send, or null. Pure. */
export function firstNonOwnerField(body: Record<string, unknown>): string | null {
  for (const key of Object.keys(body)) {
    if (!OWNER_KEYS.has(key)) return key;
  }
  return null;
}

/** A refused write's status: no row is 404, a database fault (it carries a
 *  Postgres code) is 500, and a validator refusal (no code) is 400. */
function writeFailureStatus(res: { error: string; code?: string }): number {
  if (res.error === "no row") return 404;
  return res.code ? 500 : 400;
}

export async function applyPlaceUpdate(
  admin: SupabaseClient,
  body: UpdateBody,
  opts: { actor: PlaceUpdateActor; userId: string; source: string; edition?: CheckDeps },
): Promise<Response> {
  const { actor, userId, source } = opts;

  if (actor === "owner") {
    const refused = firstNonOwnerField(body as Record<string, unknown>);
    if (refused) {
      return json(
        { ok: false, code: "not_owner_field", error: `${refused} is set by Mesita, not by the place` },
        400,
      );
    }
  }

  const blocked = reviewsTileKeyInBody(body);
  if (blocked) {
    return json({ ok: false, code: "reviews_owned", error: `${blocked} is updated by Sync` }, 400);
  }
  const placeId = (body.id ?? "").toString().trim();
  if (!placeId) return json({ ok: false, error: "id is required" }, 400);
  // The Google fields are Google's own (MESITA-2836): the categories derive
  // from google_source_types in the trigger.
  const readOnly = READ_ONLY_FIELDS.find((field) => field in body);
  if (readOnly) {
    return json({ ok: false, code: "read_only_field", error: `${readOnly} is inferred, not edited` }, 400);
  }

  const pickedPicture = typeof body.profile_photo === "string" && body.profile_photo.trim() !== ""
    ? body.profile_photo.trim()
    : null;
  if (("photos" in body && Array.isArray(body.photos)) || pickedPicture) {
    const { data: cur, error: curErr } = await readPlaces(admin, "photos").eq("id", placeId).maybeSingle();
    if (curErr) return json({ ok: false, error: curErr.message }, 500);
    if (!cur) return json({ ok: false, error: "Place not found" }, 404);
    // The profile picture passes the same guard (MESITA-3528): a photo the
    // gallery shows (before or after this save) or one the place uploaded.
    const sent = Array.isArray(body.photos)
      ? (body.photos as unknown[]).filter((u): u is string => typeof u === "string").map((u) => u.trim()).filter(Boolean)
      : [];
    const current = Array.isArray(cur.photos) ? (cur.photos as string[]) : [];
    const ctx = { placeId, supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "" };
    // The gallery: only what it already shows, or this place's uploads.
    // The picture: also any photo the same save puts in the gallery.
    const foreign = firstForeignPhoto(sent, { ...ctx, current }) ??
      (pickedPicture ? firstForeignPhoto([pickedPicture], { ...ctx, current: [...current, ...sent] }) : null);
    if (foreign) {
      return json({ ok: false, code: "photo_not_ours", error: "A photo must be one the place shows or uploaded here" }, 400);
    }
  }

  const edition = opts.edition?.config ?? await loadEditionConfig(admin);
  const families = await fetchPlaceFamilies(admin);
  const built = buildPlaceUpdate(body, families, placeEditLimits(edition));
  if (!built.ok) return built.response;
  // The typed text, once the save is known to be well formed and before
  // anything is written: a refused text changes nothing.
  const textVerdict = await checkText(
    admin,
    { door: "place-text", userId, placeId },
    typedProfileText(body as Record<string, unknown>),
    { ...opts.edition, config: edition },
  );
  const textRefused = refusalResponse("text", textVerdict);
  if (textRefused) return textRefused;
  const { update: builtUpdate, familyKeys, resetFields } = built;
  // profile_photo and family_keys are `places` columns like the rest of the
  // profile: one writePlace update carries all three, so a refused save
  // changes nothing (MESITA-6186). `update` stays the patch the pins, marks,
  // embedding refresh and ledger read.
  const { profile_photo: profilePhoto, ...update } = builtUpdate as Record<string, unknown>;
  const patch: Record<string, unknown> = { ...update };
  if ("profile_photo" in builtUpdate) patch.profile_photo = (profilePhoto as string | null) ?? null;
  if (familyKeys !== undefined) patch.family_keys = familyKeys;

  let place: Record<string, unknown>;
  if (Object.keys(patch).length > 0) {
    const updRes = await writePlace(admin, {
      mode: "update",
      id: placeId,
      patch: patch as ProfilePatch,
      // The id only: the profile row is read back below through readPlaces,
      // which embeds the 1:1 tables the `places` select cannot see.
      select: "id",
    });
    if (!updRes.ok) {
      await recordAdminOperatorEvent(admin, {
        verb: "edit",
        outcome: "failed",
        placeId,
        actorUserId: userId,
        source,
        detail: { error: updRes.error, code: updRes.code ?? null, actor },
      });
      return json(
        { ok: false, error: `place_update: ${updRes.error}`, code: updRes.code ?? null },
        writeFailureStatus(updRes),
      );
    }
    const { data: row, error } = await readPlaces(admin, PLACE_PROFILE_COLUMNS)
      .eq("id", placeId)
      .maybeSingle();
    if (error) return json({ ok: false, error: error.message }, 500);
    if (!row) return json({ ok: false, error: "Place not found" }, 404);
    place = row as unknown as Record<string, unknown>;

    if (familyKeys !== undefined) {
      console.log(JSON.stringify({
        fn: "families",
        caller: source,
        placeId,
        source: actor === "owner" ? "owner" : "operator",
        picked: familyKeys ?? [],
        outcome: familyKeys ? "written" : "cleared",
      }));
    }

    const pinRes = await persistBusinessFieldPins(admin, placeId, update, actor);
    if (!pinRes.ok) return json({ ok: false, error: `field_pin: ${pinRes.error}` }, 500);
  } else {
    const { data: row, error } = await readPlaces(admin, PLACE_PROFILE_COLUMNS)
      .eq("id", placeId)
      .maybeSingle();
    // A failed read is the server's fault (500); only a missing row is a 404.
    if (error) return json({ ok: false, error: error.message }, 500);
    if (!row) return json({ ok: false, error: "Place not found" }, 404);
    place = row as unknown as Record<string, unknown>;
  }

  // A typed Presentation, tags or families stick through every Enrich
  // (MESITA-2829, MESITA-2893): a typed value marks the field, a Reset clears
  // the mark. An owner's edit sticks the same way an operator's does.
  const marks = await markOperatorFields(admin, placeId, {
    mark: operatorFieldsInPatch(familyKeys === undefined ? update : { ...update, family_keys: familyKeys }),
    clear: resetFields,
  });
  if (!marks.ok) return json({ ok: false, error: `operator_fields: ${marks.error}` }, 500);
  place.operator_fields = marks.fields;
  // The place's own profile picture pick (MESITA-3528), as the place read
  // sends it, so a save never reads as "follows the cover".
  const { data: pickRow, error: pickErr } = await readPlaces(admin, "profile_photo", { raw: true })
    .eq("id", placeId)
    .maybeSingle();
  if (pickErr) return json({ ok: false, error: `profile_photo: ${pickErr.message}` }, 500);
  place.profile_photo_pick = (pickRow as { profile_photo?: string | null } | null)?.profile_photo ?? null;

  // The on_update row's `embedding` cell re-synthesises when the blurb inputs
  // change. A disabled row buys nothing.
  const onUpdateBuys = subprocessesFor(await loadEnrichmentTriggers(admin), "on_update");
  if (onUpdateBuys.includes("embedding") && updateTouchesEmbeddingInputs(update)) {
    queuePlaceEmbeddingsOnUpdate({
      admin,
      placeId,
      apiKey: Deno.env.get("OPENAI_KEY")?.trim(),
      logPrefix: `${source}/on-update`,
      via: "update",
    });
  }

  const familyStored = families.length > 0
    ? resolveStoredFamily((place as { family_keys?: unknown }).family_keys, families)
    : undefined;

  await recordAdminOperatorEvent(admin, {
    verb: "edit",
    outcome: "succeeded",
    placeId,
    actorUserId: userId,
    source,
    detail: {
      fields: familyKeys === undefined ? Object.keys(update) : [...Object.keys(update), "family_keys"],
      reset: resetFields,
      actor,
    },
  });

  // As business-place-get answers them: no reviewer name or photo (MESITA-4905).
  if ("google_reviews" in place) place.google_reviews = anonymousReviews(place.google_reviews);

  return json({ ok: true, place, familyStored });
}
