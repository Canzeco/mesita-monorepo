// The shared place reader (MESITA-5450 4c). A place is five tables since
// MESITA-5494 — places plus place_google, place_foursquare, place_enrichment
// and place_settings, every column under its old name. Readers ask for
// columns by name, as they asked the old `profiles` / `place_profiles` views;
// this builds the PostgREST select with the 1:1 tables embedded, maps every
// filter and order onto the table that holds its column, and hands back flat
// rows. The two columns the `profiles` view computed are computed here:
//   family_keys    the stored Mesita Families, else ["undefined"] (place_family_keys)
//   profile_photo  the owner's picture, else the cover (photos[0])
// `{ raw: true }` returns them as stored, as `place_profiles` did.
//
// Guest reads (MESITA-6247): place_google, place_foursquare and
// place_enrichment are Edge-Function-only, so a guest-facing reader passes the
// service-role client with `{ guestVisible: true }`, which applies
// places_select_public_visible by hand (GUEST_VISIBLE_STATE below). The embeds
// are !inner, so an invisible place is simply absent.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { PLACE_COLUMN_TABLE, PLACE_DB_COLUMN, placeDbColumn, type PlaceTable } from "./place-doc.ts";

/** Every readable column's table: the writable ones plus what only Postgres writes. */
export const PLACE_READ_TABLE: Record<string, PlaceTable> = {
  ...PLACE_COLUMN_TABLE,
  id: "places",
  created_at: "places",
  updated_at: "places",
  boost_tier: "places",
  is_test_place: "places",
  credit_limit_cents: "places",
  creation_payment_id: "places",
  request_count: "places",
  // The closed stamp only admin_close_place writes (MESITA-5579), read by All places (MESITA-5735).
  closed_at: "places",
  closed_by: "places",
  closed_note: "places",
  visiting_weights: "place_enrichment",
  // Stamped by the Visiting hours backfill on a place it could not build (MESITA-6180).
  visiting_hours_attempted_at: "place_enrichment",
};

/** places_select_public_visible's rule, applied by hand to a guest read
 *  through the service role (MESITA-6247). schema_invariants.test.sql pins
 *  the policy to this value: change both together. */
export const GUEST_VISIBLE_STATE = "active";

const CHILDREN: readonly Exclude<PlaceTable, "places">[] = [
  "place_google",
  "place_foursquare",
  "place_enrichment",
  "place_settings",
];

export type PlaceReadOptions = {
  /** family_keys and profile_photo as stored, not as the profiles view answered them. */
  raw?: boolean;
  /** Passed to select(): `{ count: "exact", head: true }` counts places. */
  count?: "exact" | "planned" | "estimated";
  head?: boolean;
  /** A guest-facing read through the service role: only places a guest may
   *  see (GUEST_VISIBLE_STATE), as places' RLS answers the anon key. */
  guestVisible?: boolean;
};

// Readers used the untyped supabase-js client: rows stay `any` to them.
// deno-lint-ignore no-explicit-any
export type Row = Record<string, any>;
type Result<T> = { data: T; error: { message: string; code?: string } | null; count?: number | null };

function tableOf(column: string): PlaceTable {
  const table = PLACE_READ_TABLE[column];
  if (!table) throw new Error(`place-read: unknown place column ${column}`);
  return table;
}

/** `google_place_id` → `place_google.google_place_id`; places columns stay bare. */
export function placeFilterColumn(column: string): string {
  const table = tableOf(column);
  return table === "places" ? placeDbColumn(column) : `${table}.${column}`;
}

/** The PostgREST select for these columns, plus what the two computed ones need.
 *  `alsoTables` embeds a 1:1 table a filter or order names. */
export function placeSelect(columns: string[], opts: PlaceReadOptions = {}, alsoTables: Iterable<PlaceTable> = []): string {
  const want = new Set(columns);
  if (!opts.raw && want.has("profile_photo")) want.add("photos");
  const byTable = new Map<PlaceTable, string[]>();
  for (const c of want) {
    const t = tableOf(c);
    byTable.set(t, [...(byTable.get(t) ?? []), c]);
  }
  // The renamed columns keep their old names in every row (MESITA-5450 4d).
  const parts = (byTable.get("places") ?? []).map((c) => (PLACE_DB_COLUMN[c] ? `${c}:${PLACE_DB_COLUMN[c]}` : c));
  if (parts.length === 0) parts.push("id");
  const also = new Set(alsoTables);
  for (const t of CHILDREN) {
    const cols = byTable.get(t);
    if (!cols && !also.has(t)) continue;
    // !inner: the 1:1 row exists for every place, and a filter on its column
    // must narrow the places, not only the embed.
    parts.push(`${t}!inner(${(cols ?? ["place_id"]).join(", ")})`);
  }
  return parts.join(", ");
}

function one(v: unknown): Row {
  const row = Array.isArray(v) ? v[0] : v;
  return row && typeof row === "object" ? row as Row : {};
}

/** A flat row with exactly the asked-for columns. */
export function flattenPlaceRow(raw: Row, columns: string[], opts: PlaceReadOptions = {}): Row {
  const merged: Row = { ...raw };
  for (const t of CHILDREN) Object.assign(merged, one(raw[t]));
  const out: Row = {};
  for (const c of columns) out[c] = merged[c] ?? null;
  if (!opts.raw) {
    if (columns.includes("family_keys")) {
      const stored = merged.family_keys;
      out.family_keys = Array.isArray(stored) && stored.length > 0 ? stored : ["undefined"];
    }
    if (columns.includes("profile_photo")) {
      const photos = Array.isArray(merged.photos) ? merged.photos : [];
      out.profile_photo = merged.profile_photo ?? photos[0] ?? null;
    }
  }
  return out;
}

export function parseColumns(select: string): string[] {
  return select.split(",").map((c) => c.trim()).filter(Boolean);
}

// deno-lint-ignore no-explicit-any
type Builder = any;

/**
 * A query over places, shaped like the supabase-js builder the readers used
 * on the views: select columns by name, filter and order by any place column,
 * await it (or maybeSingle / single) for flat rows.
 */
export class PlaceQuery<T = Row[]> implements PromiseLike<Result<T>> {
  #client: SupabaseClient;
  #columns: string[];
  #opts: PlaceReadOptions;
  #ops: { method: string; args: unknown[] }[] = [];
  #tables = new Set<PlaceTable>();
  #mode: "many" | "single" | "maybeSingle" = "many";

  constructor(client: SupabaseClient, select: string, opts: PlaceReadOptions = {}) {
    this.#client = client;
    this.#columns = parseColumns(select);
    this.#opts = opts;
  }

  #map(method: string, column: string, ...rest: unknown[]): this {
    this.#tables.add(tableOf(column));
    this.#ops.push({ method, args: [placeFilterColumn(column), ...rest] });
    return this;
  }
  eq(column: string, value: unknown): this {
    return this.#map("eq", column, value);
  }
  neq(column: string, value: unknown): this {
    return this.#map("neq", column, value);
  }
  in(column: string, values: readonly unknown[]): this {
    return this.#map("in", column, values);
  }
  is(column: string, value: null | boolean): this {
    return this.#map("is", column, value);
  }
  not(column: string, operator: string, value: unknown): this {
    return this.#map("not", column, operator, value);
  }
  gt(column: string, value: unknown): this {
    return this.#map("gt", column, value);
  }
  gte(column: string, value: unknown): this {
    return this.#map("gte", column, value);
  }
  lt(column: string, value: unknown): this {
    return this.#map("lt", column, value);
  }
  lte(column: string, value: unknown): this {
    return this.#map("lte", column, value);
  }
  ilike(column: string, pattern: string): this {
    return this.#map("ilike", column, pattern);
  }
  filter(column: string, operator: string, value: unknown): this {
    return this.#map("filter", column, operator, value);
  }
  overlaps(column: string, values: readonly unknown[]): this {
    return this.#map("overlaps", column, values);
  }
  contains(column: string, values: unknown): this {
    return this.#map("contains", column, values);
  }
  /** A raw PostgREST `or` over `places` columns only (a 1:1 column cannot
   *  share an `or` with a places column: query each and merge instead). */
  or(filters: string): this {
    this.#ops.push({ method: "or", args: [filters] });
    return this;
  }
  /** Orders the places; a 1:1 column orders through its embed (`place_google(col)`). */
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): this {
    const table = tableOf(column);
    this.#tables.add(table);
    this.#ops.push({ method: "order", args: [table === "places" ? placeDbColumn(column) : `${table}(${column})`, options] });
    return this;
  }
  limit(n: number): this {
    this.#ops.push({ method: "limit", args: [n] });
    return this;
  }
  range(from: number, to: number): this {
    this.#ops.push({ method: "range", args: [from, to] });
    return this;
  }
  maybeSingle(): PlaceQuery<Row | null> {
    this.#mode = "maybeSingle";
    return this as unknown as PlaceQuery<Row | null>;
  }
  single(): PlaceQuery<Row> {
    this.#mode = "single";
    return this as unknown as PlaceQuery<Row>;
  }

  /** The PostgREST select this query sends (tests read it). */
  get select(): string {
    return placeSelect(this.#columns, this.#opts, this.#tables);
  }

  async #run(): Promise<Result<T>> {
    const selectOpts = this.#opts.count || this.#opts.head ? { count: this.#opts.count, head: this.#opts.head } : undefined;
    let q: Builder = this.#client.from("places").select(this.select, selectOpts);
    if (this.#opts.guestVisible) q = q.eq(placeDbColumn("state"), GUEST_VISIBLE_STATE);
    for (const op of this.#ops) q = q[op.method](...op.args);
    if (this.#mode === "single") q = q.single();
    if (this.#mode === "maybeSingle") q = q.maybeSingle();
    const res = await q;
    if (res.error) return { data: null as T, error: res.error, count: res.count ?? null };
    const flat = (r: Row) => flattenPlaceRow(r, this.#columns, this.#opts);
    const data = this.#mode === "many"
      ? ((res.data ?? []) as Row[]).map(flat)
      : res.data
      ? flat(res.data as Row)
      : null;
    return { data: data as T, error: null, count: res.count ?? null };
  }

  then<A = Result<T>, B = never>(
    onfulfilled?: ((value: Result<T>) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.#run().then(onfulfilled, onrejected);
  }
}

/** Read places: `readPlaces(admin, "id, name, google_name").eq("slug", s).maybeSingle()`. */
export function readPlaces(client: SupabaseClient, select: string, opts: PlaceReadOptions = {}): PlaceQuery {
  return new PlaceQuery(client, select, opts);
}
