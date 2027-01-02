// _shared/admin/config-section-discovery.ts — the Discovery page's write
// (MESITA-4454).
//
// Two guards a plain normalize-and-overwrite of the sent blob would not give:
//
// 1. NO SAVE ERASES WHAT IT DID NOT SEND (H-2). The stored `params` and `map`
//    are the base and the console's are laid over them key by key, so a
//    console that predates a key (an older build without
//    `params.feeds`) or a card that sends one slice never deletes another
//    card's keys. The normalizer then rebuilds the typed keys and keeps the
//    rest (`normalizeDiscoveryConfig`).
// 2. A STALE PAGE CANNOT OVERWRITE A NEWER SAVE (H-3, DX-g). The write is
//    always `update … where id = 1 and updated_at = $expected`, with
//    `expectedUpdatedAt` the `updatedAt` the page loaded; zero rows is 409
//    `{ ok: false, code: "config_conflict", error: "config changed, reload" }`.
//    A save that sends no stamp gets the same 409 and writes nothing
//    (MESITA-5631): written blind it would land over another admin's save. A
//    stamp that is not a timestamp is 400.
//
// 3. THE SOCIAL FEED'S RANKING NUMBERS ARE REFUSED, NOT CLAMPED
//    (MESITA-6938). `social` merges one level down like `params` and `map`, so
//    a save of one key keeps the others. A sent ranking number outside its
//    bounds is 400 and nothing is written.
//
// 4. A SAVE KEEPS THE PARKED KEYS. Nothing reads `chat` and `deep` since Memo
//    left (MESITA-8237); a save writes the stored copies back untouched and
//    ignores any a caller sends.
//
// Answer: `{ ok, config, updatedAt }`, the saved config normalized.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord } from "../core/config-coerce.ts";
import { PARKED_DISCOVERY_KEYS } from "../discovery/discovery-config.ts";
import { socialConfigError } from "../discovery/discovery-social-config.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import {
  readAppConfig,
  readExpectedUpdatedAt,
  stampRequired,
  writeAppConfig,
} from "./write-config.ts";
import {
  appConfigMissing,
  type ConfigSection,
  type SectionWriteContext,
} from "./config-section-base.ts";

/** The stored blob with the incoming one laid over it: top-level keys
 *  replace, `params`, `map` and `social` merge one level down, and a feed's
 *  row number by number, so a console tab older than a number keeps it. */
export function mergeDiscoveryWrite(stored: unknown, incoming: unknown): Record<string, unknown> {
  const s = asRecord(stored);
  const i = asRecord(incoming);
  const params = { ...asRecord(s.params), ...asRecord(i.params) };
  const sentFeeds = asRecord(asRecord(i.params).feeds);
  if (Object.keys(sentFeeds).length > 0) {
    const feeds = { ...asRecord(asRecord(s.params).feeds) };
    for (const [feed, row] of Object.entries(sentFeeds)) feeds[feed] = { ...asRecord(feeds[feed]), ...asRecord(row) };
    params.feeds = feeds;
  }
  return {
    ...s,
    ...i,
    params,
    map: { ...asRecord(s.map), ...asRecord(i.map) },
    social: { ...asRecord(s.social), ...asRecord(i.social) },
  };
}

export async function readDiscoverySection(admin: SupabaseClient, section: ConfigSection): Promise<Response> {
  const res = await readAppConfig(admin, `${section.column}, updated_at`, `${section.column}_read`);
  if (!res.ok) return res.response;
  if (!res.row) return appConfigMissing();
  return jsonOk({
    config: section.normalize(res.row[section.column]),
    updatedAt: res.row.updated_at,
  });
}

export async function writeDiscoverySection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = readExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  if (expected.stamp === null) return stampRequired();
  const refused = socialConfigError(asRecord(ctx.body.config).social);
  if (refused) return jsonError(refused, 400);
  const cur = await readAppConfig(ctx.admin, `${section.column}, updated_at`, `${section.column}_read`);
  if (!cur.ok) return cur.response;
  if (!cur.row) return appConfigMissing();
  const stored = asRecord(cur.row[section.column]);
  const next = {
    ...asRecord(section.normalize(mergeDiscoveryWrite(stored, ctx.body.config))),
    ...Object.fromEntries(PARKED_DISCOVERY_KEYS.filter((k) => k in stored).map((k) => [k, stored[k]])),
  };
  const res = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp },
  );
  if (!res.ok) return res.response;
  return jsonOk({
    config: section.normalize(res.row[section.column]),
    updatedAt: res.row.updated_at,
  });
}
