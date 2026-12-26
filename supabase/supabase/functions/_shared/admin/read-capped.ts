// The bounded paged read the admin stats doors share (MESITA-6203): every
// row up to a ceiling, and a flag when the ceiling was hit, so a page can
// label a number built from a capped read as a floor, not as exact.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { chunked } from "../core/postgrest.ts";
import { isUuid } from "../places/place-id.ts";
import { readPlaces } from "../places/place-read.ts";

const PAGE = 1000;
/** A ceiling on any one read, so a runaway table never times the page out. */
export const MAX_ROWS = 50_000;

type PageRead = (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

/** Reads `page` until a short page or `maxRows`; throws on a failed page.
 *  `capped` is true when `maxRows` rows came back and more may follow. */
export async function readAllCapped<T>(
  tag: string,
  where: string,
  page: PageRead,
  maxRows = MAX_ROWS,
  pageSize = PAGE,
): Promise<{ rows: T[]; capped: boolean }> {
  const rows: T[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw new Error(`${where}: ${error.message}`);
    const got = Array.isArray(data) ? (data as T[]) : [];
    rows.push(...got);
    if (got.length < pageSize) return { rows, capped: false };
  }
  console.error(`[${tag}] capped`, JSON.stringify({ where, rows: rows.length }));
  return { rows, capped: true };
}

type KeysetPage<T> = { data: T[] | null; error: { message: string } | null };

/** Every row of a keyset-ordered read: `read(after, limit)` returns the rows
 *  strictly after the `after` row (null for the first page) in the read's
 *  order. A key never shifts under an insert the way an offset does, so no
 *  row is skipped or repeated while the list is read (MESITA-6203). Throws on
 *  a failed page: a part is never shown as the whole. */
export async function readKeyset<T>(
  read: (after: T | null, limit: number) => PromiseLike<KeysetPage<T>>,
  page = 500,
): Promise<T[]> {
  const out: T[] = [];
  let after: T | null = null;
  for (;;) {
    const { data, error } = await read(after, page);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < page) return out;
    after = rows[rows.length - 1];
  }
}

/** The last row of the page before, on a list ordered (created_at desc, id). */
export type NewestCursor = { created_at: string; id: string };

/** A request's `before` as that cursor: null when none was sent, or the
 *  reason it is refused. Both parts reach a PostgREST `or` string, so only a
 *  timestamp's characters and a uuid pass. Pure. */
export function readNewestCursor(raw: unknown): NewestCursor | null | { error: string } {
  if (raw === undefined || raw === null) return null;
  const c = raw as Record<string, unknown>;
  if (
    typeof c !== "object" || typeof c.created_at !== "string" || Number.isNaN(Date.parse(c.created_at)) ||
    !/^[0-9T:.+\-Z ]+$/.test(c.created_at) || !isUuid(c.id)
  ) return { error: "before must be { created_at, id }" };
  return { created_at: c.created_at, id: c.id };
}

type Page<T> = { data: T[] | null; error: { message: string } | null };

/** Every row of an ordered read, a page at a time (PostgREST caps one answer
 *  at max_rows). Throws on a failed page: a part is never shown as the whole.
 *  (Moved from the deleted vip-codes.ts, MESITA-5455.) */
export async function readAllPages<T>(read: (from: number, to: number) => PromiseLike<Page<T>>, page = 500): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await read(out.length, out.length + page - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < page) return out;
  }
}

type ChunkRead<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** One `in` read over many ids. The list rides in the URL, so it is read
 *  `size` ids at a time, every chunk at once; the rows come back joined, with
 *  the first chunk's error when any failed. */
export async function inChunks<T>(
  ids: string[],
  read: (chunk: string[]) => ChunkRead<T>,
  size = 100,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const parts = await Promise.all(chunked(ids, size).map(read));
  const failed = parts.find((p) => p.error);
  return { data: parts.flatMap((p) => p.data ?? []), error: failed?.error ?? null };
}

type PlaceName = { id: string; name: string | null; google_name: string | null };

/** The name a list shows for each place: Mesita's, else Google's, trimmed.
 *  A place with neither is left out, so the caller names its own fallback. */
export async function readPlaceDisplayNames(
  admin: SupabaseClient,
  ids: string[],
): Promise<{ data: Map<string, string>; error: { message: string } | null }> {
  const res = await inChunks<PlaceName>(
    ids,
    (c) => readPlaces(admin, "id, name, google_name", { raw: true }).in("id", c) as unknown as ChunkRead<PlaceName>,
  );
  const names = new Map<string, string>();
  for (const p of res.data) {
    const name = (p.name ?? "").trim() || (p.google_name ?? "").trim();
    if (name) names.set(p.id, name);
  }
  return { data: names, error: res.error };
}
