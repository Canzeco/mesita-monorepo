// _shared/admin/config-section-edition.ts — the `edition` section (MESITA-6908).
//
// app_config.edition_config, edited on Admin › Configurations › Edition: the
// two safety checks on hand edits, the moderation categories that refuse an
// edit, and the photo limits. The keys, defaults and ranges live beside the
// one reader the doors obey, _shared/edition/edition-config.ts, so the number
// on the page is the number the next upload meets.
//
// The WRITE is a per-key merge that REFUSES rather than coerces: only the
// keys sent change, and a value out of range is a 400. It is conditional on
// the `expectedUpdatedAt` the page loaded: none is 409 `stampRequired()`, a
// stale one 409 `config_conflict`, and nothing is written.
//
// The READ also carries what the page prints and holds no copy of: `limits`
// (the ranges), `categories` (every moderation category, and whether OpenAI
// judges it on a photo) and `refusals` (the trail: how many edits the checks
// refused in the last 30 days and the newest rows, with the place's name).
// A trail that cannot be read is `refusals.error`; it never fails the read.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord } from "../core/config-coerce.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import { IMAGE_CATEGORIES, MODERATION_CATEGORIES } from "../integrations/openai/moderation.ts";
import { EDITION_LIMITS, editionConfigFrom, validateEditionChanges } from "../edition/edition-config.ts";
import { readPlaces } from "../places/place-read.ts";
import { readAppConfig, requireExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";
import { appConfigMissing, type ConfigSection, type SectionWriteContext } from "./config-section-base.ts";

/** How far back the count looks, and how many rows the page lists. */
export const REFUSALS_DAYS = 30;
export const REFUSALS_LATEST = 20;

export type EditionRefusalRow = {
  id: string;
  created_at: string;
  user_id: string | null;
  place_id: string | null;
  place_name: string | null;
  door: string;
  check_kind: string;
  outcome: string;
  categories: string[];
};

export type EditionRefusals = {
  days: number;
  /** Edits a check flagged in the window; null when the trail could not be read. */
  refused: number | null;
  /** Edits refused because the check could not run, in the window. */
  unavailable: number | null;
  latest: EditionRefusalRow[];
  error: string | null;
};

const CATEGORIES = MODERATION_CATEGORIES.map((key) => ({ key, photos: IMAGE_CATEGORIES.includes(key) }));

/** The trail as the page shows it. Never throws and never fails the read. */
export async function readEditionRefusals(admin: SupabaseClient, now = new Date()): Promise<EditionRefusals> {
  const empty: EditionRefusals = { days: REFUSALS_DAYS, refused: null, unavailable: null, latest: [], error: null };
  try {
    const since = new Date(now.getTime() - REFUSALS_DAYS * 86_400_000).toISOString();
    const count = (outcome: string) =>
      admin.from("edition_refusals").select("id", { count: "exact", head: true }).eq("outcome", outcome).gte("created_at", since);
    const [refused, unavailable, latest] = await Promise.all([
      count("refused"),
      count("unavailable"),
      admin
        .from("edition_refusals")
        .select("id, created_at, user_id, place_id, door, check_kind, outcome, categories")
        .order("created_at", { ascending: false })
        .limit(REFUSALS_LATEST),
    ]);
    const error = refused.error ?? unavailable.error ?? latest.error;
    if (error) return { ...empty, error: error.message };
    const rows = (latest.data ?? []) as Omit<EditionRefusalRow, "place_name">[];
    const placeIds = [...new Set(rows.map((r) => r.place_id).filter((id): id is string => !!id))];
    const names = new Map<string, string>();
    if (placeIds.length > 0) {
      const { data, error: nameErr } = await readPlaces(admin, "id, name").in("id", placeIds);
      // A name that cannot be read leaves the id on the row; the trail still shows.
      if (nameErr) console.error(`[edition] place names: ${nameErr.message}`);
      for (const p of (data ?? []) as unknown as { id: string; name: string | null }[]) if (p.name) names.set(p.id, p.name);
    }
    return {
      days: REFUSALS_DAYS,
      refused: refused.count ?? 0,
      unavailable: unavailable.count ?? 0,
      latest: rows.map((r) => ({ ...r, place_name: r.place_id ? names.get(r.place_id) ?? null : null })),
      error: null,
    };
  } catch (e) {
    return { ...empty, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function readEditionSection(admin: SupabaseClient, section: ConfigSection): Promise<Response> {
  const res = await readAppConfig(admin, `${section.column}, updated_at`, section.readError ?? `${section.column}_read`);
  if (!res.ok) return res.response;
  if (!res.row) return appConfigMissing();
  return jsonOk({
    config: editionConfigFrom(res.row[section.column]),
    updatedAt: res.row.updated_at,
    limits: EDITION_LIMITS,
    categories: CATEGORIES,
    refusals: await readEditionRefusals(admin),
  });
}

export async function writeEditionSection(ctx: SectionWriteContext, section: ConfigSection): Promise<Response> {
  const expected = requireExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  const checked = validateEditionChanges(ctx.body.config);
  if (!checked.ok) return jsonError(checked.error, 400);

  const cur = await readAppConfig(ctx.admin, section.column, `${section.column}_read`);
  if (!cur.ok) return cur.response;
  if (!cur.row) return appConfigMissing();

  const next = { ...asRecord(cur.row[section.column]), ...checked.changes };
  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp },
  );
  if (!saved.ok) return saved.response;
  return jsonOk({
    config: editionConfigFrom(saved.row[section.column]),
    updatedAt: saved.row.updated_at,
    limits: EDITION_LIMITS,
    categories: CATEGORIES,
  });
}
