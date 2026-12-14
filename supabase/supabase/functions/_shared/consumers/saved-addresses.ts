// The one reader and writer of public.consumer_saved_addresses (MESITA-6914):
// a signed-in guest's saved addresses, Home · Work · Hotel · Other, the
// points the phone's Location window offers under Current location.
//
// Every read and write is scoped by `consumerId`, the JWT's user id, never a
// body field: a guest can only ever list, add, rename or delete their own.
// Each answer is the guest's whole list after the write, oldest first, so
// the phone paints it without a second read.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";

export const SAVED_ADDRESSES_MAX = 8;
export const ADDRESS_KINDS = ["home", "work", "hotel", "other"] as const;
export type AddressKind = typeof ADDRESS_KINDS[number];

const COLUMNS = "id, address_kind, address_line, lat, lng";
const TABLE = "consumer_saved_addresses";

type Row = { id: string; address_kind: AddressKind; address_line: string; lat: number; lng: number };
export type SavedAddressWire = { id: string; kind: AddressKind; line: string; lat: number; lng: number };

const toWire = (r: Row): SavedAddressWire => ({ id: r.id, kind: r.address_kind, line: r.address_line, lat: r.lat, lng: r.lng });

const isKind = (v: unknown): v is AddressKind => typeof v === "string" && (ADDRESS_KINDS as readonly string[]).includes(v);
const isLat = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= -90 && v <= 90;
const isLng = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= -180 && v <= 180;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (v: unknown): string | null => (typeof v === "string" && UUID.test(v.trim()) ? v.trim() : null);

export type Ctx = { admin: SupabaseClient; consumerId: string; fn: string };

async function readList(ctx: Ctx): Promise<{ ok: true; list: SavedAddressWire[] } | { ok: false; response: Response }> {
  const { data, error } = await ctx.admin
    .from(TABLE)
    .select(COLUMNS)
    .eq("consumer_id", ctx.consumerId)
    .order("created_at", { ascending: true })
    .limit(SAVED_ADDRESSES_MAX);
  if (error) {
    return { ok: false, response: failWithRequestId(ctx.fn, "Couldn't load your saved addresses. Try again.", error, { step: "read" }) };
  }
  return { ok: true, list: ((data ?? []) as Row[]).map(toWire) };
}

/** The caller's saved addresses, oldest first. */
export async function listSavedAddresses(ctx: Ctx): Promise<Response> {
  const res = await readList(ctx);
  return res.ok ? json({ ok: true, addresses: res.list }) : res.response;
}

export type SaveAddressBody = {
  op?: unknown;
  id?: unknown;
  kind?: unknown;
  line?: unknown;
  lat?: unknown;
  lng?: unknown;
};

/**
 * One write under `consumerId`:
 *   add     { kind, line, lat, lng } a new address; a ninth is 409 `full`.
 *   rename  { id, kind }             another of Home · Work · Hotel · Other.
 *   remove  { id }                   gone; an id that is not the caller's is a no-op.
 * Answers `{ ok: true, addresses }`, the caller's list after the write.
 */
export async function saveAddress(ctx: Ctx, body: SaveAddressBody): Promise<Response> {
  const { admin, consumerId, fn } = ctx;
  const fail = (err: unknown) => failWithRequestId(fn, "Couldn't update your saved addresses. Try again.", err, { step: String(body.op) });

  if (body.op === "remove") {
    const id = idOf(body.id);
    if (!id) return json({ ok: false, error: "id is required" }, 400);
    const { error } = await admin.from(TABLE).delete().eq("consumer_id", consumerId).eq("id", id);
    if (error) return fail(error);
    return await listSavedAddresses(ctx);
  }

  if (body.op === "rename") {
    const id = idOf(body.id);
    if (!id) return json({ ok: false, error: "id is required" }, 400);
    if (!isKind(body.kind)) return json({ ok: false, error: "kind must be home, work, hotel or other" }, 400);
    const { error } = await admin
      .from(TABLE)
      .update({ address_kind: body.kind, updated_at: new Date().toISOString() })
      .eq("consumer_id", consumerId)
      .eq("id", id);
    if (error) return fail(error);
    return await listSavedAddresses(ctx);
  }

  if (body.op !== "add") return json({ ok: false, error: "op must be add, rename or remove" }, 400);
  if (!isKind(body.kind)) return json({ ok: false, error: "kind must be home, work, hotel or other" }, 400);
  const line = typeof body.line === "string" ? body.line.trim() : "";
  if (!line || line.length > 400) return json({ ok: false, error: "line must be 1 to 400 characters" }, 400);
  if (!isLat(body.lat) || !isLng(body.lng)) return json({ ok: false, error: "lat and lng must be a point" }, 400);

  const before = await readList(ctx);
  if (!before.ok) return before.response;
  if (before.list.length >= SAVED_ADDRESSES_MAX) {
    return json({ ok: false, code: "full", error: `at most ${SAVED_ADDRESSES_MAX} saved addresses` }, 409);
  }
  const { error } = await admin.from(TABLE).insert({
    consumer_id: consumerId,
    address_kind: body.kind,
    address_line: line,
    lat: body.lat,
    lng: body.lng,
  });
  if (error) {
    // 23503: no consumers row for this user (never onboarded).
    if (error.code === "23503") return json({ ok: false, error: "No account found" }, 404);
    return fail(error);
  }
  return await listSavedAddresses(ctx);
}
