// The place aggregate — validator + THE write door (MESITA-1279, split from
// MESITA-1247 "Mesita as documents" §C). Since MESITA-5494 (backend refactor
// 4b) a place is five tables, split by writer, every column under its old name:
//   • places            the place itself: slug, state, content_state, currency,
//                        the name (Google's, copied in) and every field Mesita/owner/operator says
//   • place_google      what Google says        • place_foursquare  what Foursquare says
//   • place_enrichment  what the Enricher measured or derived
//   • place_settings    the owner's switches (reservations, pay, payments)
// The four 1:1 rows exist from the place's birth (trigger places_children_init).
// `profiles` and `place_profiles` are views over them with their old columns,
// for readers only; this door never writes a view. A caller hands one patch
// (any mix of columns); writePlace validates it and splits it by
// PLACE_COLUMN_TABLE.
//
// THE TWO-BELT PATTERN (StampableCrenupStep, crenup-report.ts; see
// consumer-doc.ts for the fuller writeup):
//   Belt 1 — TypeScript. PlaceWriteArgs.patch is typed PlaceProfilePatch /
//     PlacePatch / ProfilePatch (closed key sets), not
//     Record<string, unknown>.
//   Belt 2 — runtime. validatePlaceProfilePatch / validatePlacePatch /
//     validateProfilePatch re-check the same closed key sets (HTTP JSON has
//     no compiler) plus the shape and range invariants below. A malformed
//     patch never reaches Postgres.
//
// LANDMINES CARRIED IN FROM REPO LAW (MESITA-1279's issue body), enforced
// here rather than rediscovered:
//   • `places.name` is Google's name (MESITA-6669): a trigger copies
//     place_google.google_name into it. Only Create seeds it (save-place.ts);
//     `_shared/guards/place-name-writes.test.ts` source-scans every other
//     write for a bare `name:`.
//   • `google_place_id` is the immutable external identity spine once set.
//     The one caller that ever WRITES it is the create path (save-place.ts,
//     mode: "insert"); no update call site in the codebase sets it.
//     writePlace() enforces the rule at the door: `google_place_id` in an
//     UPDATE patch is refused before validation even runs.
//
// THE INVARIANTS below mirror LIVE Postgres CHECK constraints (pulled via
// `pg_get_constraintdef` against the `place_profiles` / `places` tables, MESITA
// project) and the two tables' native Postgres enum columns (`place_state`,
// `content_state`, pulled via `pg_enum`) — not invented rules. Each group
// in place-patch-validate.ts names the constraint it mirrors. One invariant is only PARTIALLY checkable from a
// patch alone (place_profiles_name_present + the name-fallback trigger, see checkPlaceNameSourceInvariant)
// — Postgres, which sees the whole row, is the final authority there.
//
// Deliberately NOT here: URL shape (`isUrl`), hours structure
// (`sanitiseHours`), tag normalization, phone E.164 shape, category
// resolution. None of those are DB constraints — they are HTTP-input
// business rules business-place-update (and friends) already own and
// validate before a patch ever reaches this door. This validator checks the
// STORED SHAPE Postgres itself would reject, same posture consumer-doc.ts
// took for birthday / avatar_url.

//
// THE SPLIT (MESITA-7033): the row shapes and patch keys live in
// place-row-shape.ts, the validator (Belt 2) in place-patch-validate.ts and
// the column → table map in place-column-table.ts. This file keeps every write.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { ProfilePatch } from "./place-row-shape.ts";
import { validateProfilePatch } from "./place-patch-validate.ts";
import {
  PLACE_COLUMN_TABLE,
  type PlaceColumn,
  placeDbColumn,
  placeDbSelect,
  type PlaceTable,
} from "./place-column-table.ts";

/** The 1:1 tables, in write order: Google last but one so its category wins, as before. */
const CHILD_TABLES: readonly Exclude<PlaceTable, "places">[] = [
  "place_foursquare",
  "place_enrichment",
  "place_settings",
  "place_google",
];

/** Splits a validated patch by table. */
function splitPlacePatch(patch: Record<string, unknown>): Map<PlaceTable, Record<string, unknown>> {
  const out = new Map<PlaceTable, Record<string, unknown>>();
  for (const [key, value] of Object.entries(patch)) {
    const table = PLACE_COLUMN_TABLE[key as PlaceColumn];
    if (!table) continue;
    const part = out.get(table) ?? {};
    part[placeDbColumn(key)] = value;
    out.set(table, part);
  }
  return out;
}

/** Removes category (and its label) from a `places` part, to write after Google. */
function takeCategory(placesPart: Record<string, unknown>): Record<string, unknown> | null {
  if (!("category" in placesPart)) return null;
  const out: Record<string, unknown> = { category: placesPart.category };
  delete placesPart.category;
  if ("category_label" in placesPart) {
    out.category_label = placesPart.category_label;
    delete placesPart.category_label;
  }
  return out;
}

/** An update that names a category AND new Google types: the Google category wins when it maps.
 *  No caller guards such an update with onlyWhile/unlessWhile; they are not applied here. */
async function writeCategoryAfterGoogle(
  admin: SupabaseClient,
  args: Extract<PlaceWriteArgs, { mode: "update" }>,
  parts: Map<PlaceTable, Record<string, unknown>>,
  placesPart: Record<string, unknown>,
  category: Record<string, unknown>,
): Promise<PlaceWriteResult> {
  const before = await admin.from("places").select("category").eq("id", args.id).maybeSingle();
  if (before.error) return { ok: false, error: before.error.message, code: before.error.code };
  if (!before.data) return { ok: true, row: null };
  const placesOnly = Object.keys(placesPart).length > 0 ? placesPart : null;
  if (placesOnly) {
    const { error } = await admin.from("places").update(placesOnly).eq("id", args.id);
    if (error) return { ok: false, error: error.message, code: error.code };
  }
  const failed = await writeChildren(admin, args.id, parts);
  if (failed) return failed;
  const after = await admin.from("places").select("category").eq("id", args.id).maybeSingle();
  if (after.error) return { ok: false, error: after.error.message, code: after.error.code };
  if ((after.data as { category?: unknown } | null)?.category === (before.data as { category?: unknown }).category) {
    const { error } = await admin.from("places").update(category).eq("id", args.id);
    if (error) return { ok: false, error: error.message, code: error.code };
  }
  if (!args.select) return { ok: true, row: null };
  const { data, error } = await admin.from("places").select(placeDbSelect(args.select)).eq("id", args.id).maybeSingle();
  if (error) return { ok: false, error: error.message, code: error.code };
  return { ok: true, row: data as unknown as Record<string, unknown> | null };
}

/** A stamp-guarded update (MESITA-6260): the check and every table's write are
 *  one place_write call, so nothing can land between them. It takes no
 *  content_state guard and no Google-category handoff: its one caller, the
 *  Enrich commit, sends neither. */
async function writeIfUnchanged(
  admin: SupabaseClient,
  args: Extract<PlaceWriteArgs, { mode: "update" }>,
  parts: Map<PlaceTable, Record<string, unknown>>,
): Promise<PlaceWriteResult> {
  const googlePart = parts.get("place_google") ?? {};
  if (args.onlyWhile || args.unlessWhile || "google_types" in googlePart || "google_source_types" in googlePart) {
    return { ok: false, error: "a stamp-guarded write takes no content_state guard and no Google types" };
  }
  if (Object.keys(parts.get("places") ?? {}).length === 0) {
    return { ok: false, error: "a stamp-guarded write needs a places column" };
  }
  const { data, error } = await admin.rpc("place_write", {
    p_id: args.id,
    p_parts: Object.fromEntries(parts),
    p_expect_updated_at: args.onlyIfUpdatedAt,
  });
  if (error) return { ok: false, error: error.message, code: error.code };
  const answer = data as { ok?: boolean; code?: string } | null;
  if (answer?.ok !== true) {
    return answer?.code === "stale"
      ? { ok: false, error: "the place changed since the stamp", code: "stale" }
      : { ok: false, error: "no row" };
  }
  if (!args.select) return { ok: true, row: null };
  const read = await admin.from("places").select(placeDbSelect(args.select)).eq("id", args.id).maybeSingle();
  if (read.error) return { ok: false, error: read.error.message, code: read.error.code };
  return { ok: true, row: read.data as unknown as Record<string, unknown> | null };
}

// ── writePlace — THE write door ─────────────────────────────────────────────

type PlaceWriteResult =
  | { ok: true; row: Record<string, unknown> | null }
  | { ok: false; error: string; code?: string };

type SelectMode = "single" | "maybeSingle";

type PlaceWriteArgs =
  | {
    mode: "insert";
    /** The place's id; omitted, Postgres picks one. */
    id?: string;
    /** Must carry slug and name (or google_name). */
    patch: ProfilePatch;
    /** Columns of `places` to read back from the insert. */
    select?: string;
    selectMode?: SelectMode;
    /** Insert-only (MESITA-5180): the place_creation_payments row whose paid
     *  create mints this place. Not a patch key, so no editor can write it. */
    creationPaymentId?: string;
  }
  | {
    mode: "update";
    id: string;
    patch: ProfilePatch;
    /** Columns of `places` to read back. */
    select?: string;
    selectMode?: SelectMode;
    /** Match only a row still in this content_state. A row that already left it is not written. */
    onlyWhile?: "generating";
    /** Match only a row NOT in this content_state: a claim that loses to a run already in flight. */
    unlessWhile?: "generating";
    /** Write only while places.updated_at still equals this stamp, in the same
     *  SQL call as the write (MESITA-6260). A row that moved answers code
     *  "stale" and nothing is written. Needs a `places` column in the patch. */
    onlyIfUpdatedAt?: string;
  }
  | { mode: "delete"; id: string };

/** The business console's field pins (MESITA-2029): merge these pins into
 *  `enrichment_sources.pins` in one SQL call (place_enrichment_pins_merge,
 *  MESITA-6184), so a concurrent write to another key or another pin is never
 *  dropped. It lives here so this file stays the one writer of
 *  place_enrichment (MESITA-5448); field-correction-writer.ts builds the pins. */
export async function writePlaceEnrichmentPins(
  admin: SupabaseClient,
  placeId: string,
  pins: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  const { data, error } = await admin.rpc("place_enrichment_pins_merge", { p_place: placeId, p_pins: pins });
  if (error) return { error };
  if ((data as { ok?: boolean } | null)?.ok !== true) return { error: { message: "place_enrichment row missing" } };
  return { error: null };
}

/** The owner's operator-field marks (MESITA-2829): mark and clear in one SQL
 *  call that locks the row (place_operator_fields_apply, MESITA-6184). */
export async function writePlaceOperatorFields(
  admin: SupabaseClient,
  placeId: string,
  change: { mark: readonly string[]; clear: readonly string[] },
): Promise<{ ok: true; fields: string[] } | { ok: false; error: string }> {
  const { data, error } = await admin.rpc("place_operator_fields_apply", {
    p_place: placeId,
    p_mark: [...change.mark],
    p_clear: [...change.clear],
  });
  if (error) return { ok: false, error: error.message };
  const answer = data as { ok?: boolean; fields?: unknown } | null;
  if (answer?.ok !== true || !Array.isArray(answer.fields)) return { ok: false, error: "place_enrichment row missing" };
  return { ok: true, fields: answer.fields.filter((f): f is string => typeof f === "string") };
}

/** The Visiting hours backfill's stamp (MESITA-6180): these places were tried
 *  and built no table, so the next run reads the never-tried first. It lives
 *  here so this file stays the one writer of place_enrichment. */
export async function writeVisitingHoursAttempts(
  admin: SupabaseClient,
  placeIds: string[],
  at: string,
): Promise<{ error: { message: string } | null }> {
  if (placeIds.length === 0) return { error: null };
  const { error } = await admin
    .from("place_enrichment")
    .update({ visiting_hours_attempted_at: at })
    .in("place_id", placeIds);
  return { error };
}

/** The owner's payment switches (business payment-switch.ts builds the stamp).
 *  Update the row, insert only when there is none (MESITA-3603): an upsert's
 *  INSERT half is CHECKed before ON CONFLICT, with the column defaults. Every
 *  place has its row from birth (places_children_init), so the insert is the
 *  fallback for a place older than that. */
export async function writePlaceSwitches(
  admin: SupabaseClient,
  placeId: string,
  stamp: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  const updated = await admin.from("place_settings").update(stamp).eq("place_id", placeId).select("place_id");
  if (updated.error || (updated.data?.length ?? 0) > 0) return { error: updated.error };
  const { error } = await admin.from("place_settings").insert({ place_id: placeId, ...stamp });
  return { error };
}

type Built = { data: unknown; error: { message: string; code?: string } | null };

async function finish(
  builder: { select(cols: string): { single(): PromiseLike<Built>; maybeSingle(): PromiseLike<Built> } } & PromiseLike<Built>,
  select: string | undefined,
  selectMode: SelectMode,
): Promise<PlaceWriteResult> {
  if (select) {
    const withSelect = builder.select(select);
    const { data, error } = selectMode === "maybeSingle" ? await withSelect.maybeSingle() : await withSelect.single();
    if (error) return { ok: false, error: error.message, code: error.code };
    return { ok: true, row: data as Record<string, unknown> | null };
  }
  const { error } = await builder;
  if (error) return { ok: false, error: error.message, code: error.code };
  return { ok: true, row: null };
}

/** Writes the 1:1 parts. Every place has all four rows from birth (places_children_init). */
async function writeChildren(
  admin: SupabaseClient,
  id: string,
  parts: Map<PlaceTable, Record<string, unknown>>,
): Promise<PlaceWriteResult | null> {
  for (const table of CHILD_TABLES) {
    const part = parts.get(table);
    if (!part) continue;
    const { data, error } = await admin.from(table).update(part).eq("place_id", id).select("place_id");
    if (error) return { ok: false, error: error.message, code: error.code };
    // A place that does not exist has no 1:1 row: say so instead of reporting success.
    if (Array.isArray(data) && data.length === 0) return { ok: false, error: "no row" };
  }
  return null;
}

/**
 * THE place aggregate's write door. Every insert/update/delete of a place —
 * `places` and its four 1:1 tables — goes through this: the patch is checked
 * against the aggregate's closed key set and invariants, then split by the
 * table that holds each column (PLACE_COLUMN_TABLE). `places` is written
 * first (its row decides whether a guarded update matches), the 1:1 tables
 * after, Google last so a new Google category wins over a category in the
 * same patch, as it did when one trigger saw both. An unguarded update that
 * spans more than one table is ONE transaction (place_write, MESITA-6184): a
 * failed 1:1 write rolls the `places` write back. A guarded update, a category
 * after Google and an insert are still separate calls: a failed 1:1 write
 * after a written `places` row returns the error; an insert that fails after
 * its `places` row deletes that row again (and logs it when that delete fails).
 * `select` reads columns of `places` back.
 */
export async function writePlace(
  admin: SupabaseClient,
  args: PlaceWriteArgs,
): Promise<PlaceWriteResult> {
  if (args.mode === "delete") {
    const { error } = await admin.from("places").delete().eq("id", args.id);
    if (error) return { ok: false, error: error.message, code: error.code };
    return { ok: true, row: null };
  }

  // google_place_id is the immutable identity spine once set (see header) —
  // only mode: "insert" may write it.
  if (args.mode === "update" && "google_place_id" in (args.patch as Record<string, unknown>)) {
    return {
      ok: false,
      error: "google_place_id is immutable once set — only the create path may write it",
    };
  }

  const validated = validateProfilePatch(args.patch);
  if (!validated.ok) return { ok: false, error: validated.error };
  const patch: Record<string, unknown> = { ...validated.patch };
  // A blank name follows Google's label. The trigger reads the stored label,
  // so a new label in the same patch is applied here.
  if (typeof patch.name === "string" && !patch.name.trim() && typeof patch.google_name === "string") {
    patch.name = patch.google_name.trim();
  }
  const parts = splitPlacePatch(patch);
  const placesPart = parts.get("places") ?? {};
  const selectMode = args.selectMode ?? "single";

  if (args.mode === "insert") {
    if (!("name" in placesPart) && typeof patch.google_name === "string") {
      placesPart.name = patch.google_name.trim();
    }
    // The category waits for Google: a Google category in the same patch wins,
    // as it did when one trigger saw both columns.
    const category = takeCategory(placesPart);
    const row: Record<string, unknown> = {
      ...(args.id ? { id: args.id } : {}),
      ...placesPart,
      ...(args.creationPaymentId ? { creation_payment_id: args.creationPaymentId } : {}),
    };
    const select = placeDbSelect(args.select && !/\bid\b/.test(args.select) ? `id, ${args.select}` : args.select ?? "id");
    const inserted = await finish(admin.from("places").insert(row), select, "single");
    if (!inserted.ok || !inserted.row) return inserted.ok ? { ok: false, error: "no row" } : inserted;
    const id = inserted.row.id as string;
    let failed = await writeChildren(admin, id, parts);
    if (!failed && category) {
      const { error } = await admin.from("places").update(category).eq("id", id).eq("category", "undefined");
      if (error) failed = { ok: false, error: error.message, code: error.code };
    }
    if (failed) {
      // Compensate: a create leaves a whole place or none.
      const undo = await admin.from("places").delete().eq("id", id);
      if (undo.error) {
        console.error(JSON.stringify({
          event: "place_insert_rollback_failed",
          place: id,
          error: undo.error.message,
          cause: failed.ok ? null : failed.error,
        }));
      }
      return failed;
    }
    return { ok: true, row: args.select ? inserted.row : null };
  }

  // mode === "update"
  if (args.onlyIfUpdatedAt) return await writeIfUnchanged(admin, args, parts);
  const googlePart = parts.get("place_google") ?? {};
  if ("google_types" in googlePart || "google_source_types" in googlePart) {
    const category = takeCategory(placesPart);
    if (category) return await writeCategoryAfterGoogle(admin, args, parts, placesPart, category);
  }
  const guarded = !!(args.onlyWhile || args.unlessWhile);
  if (!guarded && parts.size > 1) {
    const { data, error } = await admin.rpc("place_write", { p_id: args.id, p_parts: Object.fromEntries(parts) });
    if (error) return { ok: false, error: error.message, code: error.code };
    if ((data as { ok?: boolean } | null)?.ok !== true) return { ok: false, error: "no row" };
    if (!args.select) return { ok: true, row: null };
    const read = await admin.from("places").select(placeDbSelect(args.select)).eq("id", args.id).maybeSingle();
    if (read.error) return { ok: false, error: read.error.message, code: read.error.code };
    return { ok: true, row: read.data as unknown as Record<string, unknown> | null };
  }
  if (Object.keys(placesPart).length > 0 || guarded || args.select) {
    let builder = Object.keys(placesPart).length > 0
      ? admin.from("places").update(placesPart).eq("id", args.id)
      : null;
    if (builder) {
      if (args.onlyWhile) builder = builder.eq("content_status", args.onlyWhile);
      if (args.unlessWhile) builder = builder.neq("content_status", args.unlessWhile);
      const needRow = guarded || !!args.select;
      const res = await finish(builder, needRow ? placeDbSelect(args.select ?? "id") : undefined, needRow ? "maybeSingle" : selectMode);
      if (!res.ok) return res;
      if (needRow && !res.row) {
        // A guarded update that matched nothing writes nothing else.
        if (selectMode === "single" && args.select && !guarded) return { ok: false, error: "no row" };
        return { ok: true, row: null };
      }
      const failed = await writeChildren(admin, args.id, parts);
      if (failed) return failed;
      return { ok: true, row: args.select ? res.row : null };
    }
    // No `places` column in the patch: the guard and the read-back look at the row as it is.
    let read = admin.from("places").select(placeDbSelect(args.select ?? "id")).eq("id", args.id);
    if (args.onlyWhile) read = read.eq("content_status", args.onlyWhile);
    if (args.unlessWhile) read = read.neq("content_status", args.unlessWhile);
    const { data, error } = await read.maybeSingle();
    if (error) return { ok: false, error: error.message, code: error.code };
    if (!data) {
      if (selectMode === "single" && args.select && !guarded) return { ok: false, error: "no row" };
      return { ok: true, row: null };
    }
    const failed = await writeChildren(admin, args.id, parts);
    if (failed) return failed;
    return { ok: true, row: args.select ? data as unknown as Record<string, unknown> : null };
  }
  const failed = await writeChildren(admin, args.id, parts);
  if (failed) return failed;
  return { ok: true, row: null };
}

/**
 * Compare-and-swap of place_enrichment.enrichment (MESITA-6176): writes `next`
 * only while the stored map still equals `expected` (null = nothing stored),
 * so two stages merging the step map at once cannot drop each other's pieces.
 * `swapped` is false when another writer got there first.
 */
export async function swapEnrichmentMap(
  admin: SupabaseClient,
  placeId: string,
  expected: unknown | null,
  next: unknown,
): Promise<{ ok: true; swapped: boolean } | { ok: false; error: string }> {
  const base = admin.from("place_enrichment").update({ enrichment: next }).eq("place_id", placeId);
  const { data, error } = await (expected === null
    ? base.is("enrichment", null)
    : base.eq("enrichment", JSON.stringify(expected))).select("place_id");
  if (error) return { ok: false, error: error.message };
  return { ok: true, swapped: (data ?? []).length > 0 };
}
