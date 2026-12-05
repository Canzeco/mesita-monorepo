// A place's waiter codes, from the owner's side (MESITA-5767; schema
// MESITA-5710). The owner creates one code per waiter and names it; the
// waiter types the code during the checkout (MESITA-5773 reads
// `waiterCodeHash` from here, so both sides hash the same way).
//
//   list   any member who can open the place (owner, editor, Mesita staff):
//          id, name, disabled, created_at and the bills each code handled in
//          the last 30 days. Never the code, never its hash.
//   save   only who `canManage` the place: create, rename, disable or
//          re-enable, or new digits for an existing name. Mesita draws the
//          digits; the clear code is in that one response and nowhere else.
//
// The code is never stored or logged. place_waiter_codes.code_hash is
// HMAC-SHA-256 over `<place id>:<digits>`, keyed from the service role key
// with its own label, the way scan-token.ts keys its tokens: no new secret.
// Rotating the service role key makes every code stop matching; the owner
// then issues new codes (Docs › Credits, Pay Bill).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { canManage, ownerOnly, type PlaceAccess, requirePlaceAccess } from "./place-access.ts";

/** Digits in a code (Docs › Credits: a code is 4 digits). */
export const WAITER_CODE_DIGITS = 4;
/** Active codes a place may hold, so the codes never crowd the code space. */
export const WAITER_CODES_MAX = 50;
/** Draws before a create gives up on finding free digits (never at 50 of 10,000). */
const DRAWS = 20;
/** The list shows at most this many codes, newest first. */
const LIST_MAX = 200;
const COUNT_DAYS = 30;
const NAME_MAX = 40;

export type WaiterCodeRow = { id: string; name: string; disabled: boolean; created_at: string };
export type WaiterCodeListed = WaiterCodeRow & { bills_30d: number };

type DbRow = { id: string; name: string; disabled_at: string | null; created_at: string };
const COLUMNS = "id, name, disabled_at, created_at";
const shape = (r: DbRow): WaiterCodeRow => ({ id: r.id, name: r.name, disabled: r.disabled_at !== null, created_at: r.created_at });

function fail(status: number, code: string, error: string): Response {
  return json({ ok: false, code, error }, status);
}

/** A uniform random code of WAITER_CODE_DIGITS digits (rejection sampling, no modulo bias). */
export function drawWaiterCode(): string {
  const space = 10 ** WAITER_CODE_DIGITS;
  const limit = Math.floor(0x1_0000_0000 / space) * space;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return String(buf[0] % space).padStart(WAITER_CODE_DIGITS, "0");
  }
}

/**
 * The keyed hash place_waiter_codes and waiter_code_check hold: 64 hex.
 * The place id is lowercased first, so a hash never depends on the letter case
 * a caller sent (the database stores uuids lowercase).
 */
export async function waiterCodeHash(serviceKey: string, placeId: string, code: string): Promise<string> {
  if (!serviceKey) throw new Error("waiter code key missing");
  const keyBytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`waiter-code-key:${serviceKey}`)),
  );
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${placeId.toLowerCase()}:${code}`)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ── List ────────────────────────────────────────────────────────────────────

export async function listWaiterCodes(admin: SupabaseClient, placeId: string, nowMs = Date.now()): Promise<WaiterCodeListed[]> {
  const { data, error } = await admin.from("place_waiter_codes").select(COLUMNS)
    .eq("place_id", placeId).order("created_at", { ascending: false }).limit(LIST_MAX);
  if (error) throw new Error(`place_waiter_codes: ${error.message}`);
  const rows = (data ?? []) as DbRow[];
  const since = new Date(nowMs - COUNT_DAYS * 86_400_000).toISOString();
  // One head count per code: pay_bills_waiter_code_idx answers each, and a
  // count never meets the 1000-row cap a plain select would.
  const counts = await Promise.all(rows.map(async (r) => {
    const c = await admin.from("pay_bills").select("id", { count: "exact", head: true })
      .eq("waiter_code_id", r.id).eq("place_id", placeId).gte("created_at", since);
    if (c.error) throw new Error(`pay_bills: ${c.error.message}`);
    return c.count ?? 0;
  }));
  return rows.map((r, i) => ({ ...shape(r), bills_30d: counts[i] }));
}

/** business-waiter-codes-list: access, then the list. */
export async function waiterCodesListDoor(admin: SupabaseClient, user: AuthedUser, body: Record<string, unknown>): Promise<Response> {
  const placeId = body.place_id;
  if (!isUuid(placeId)) return fail(400, "bad_request", "place_id must be a Mesita place id");
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  return json({ ok: true, codes: await listWaiterCodes(admin, placeId) });
}

// ── Save ────────────────────────────────────────────────────────────────────

export type SaveInput = { id: string | null; name: string | null; disabled: boolean | null; newCode: boolean };

/** The body as a save, or the 400 it earns. Pure. */
export function readSaveInput(body: Record<string, unknown>): SaveInput | Response {
  const { id, name, disabled, new_code: newCode } = body;
  if (id !== undefined && id !== null && !isUuid(id)) return fail(400, "bad_request", "id must be a waiter code id");
  if (name !== undefined && name !== null && typeof name !== "string") return fail(400, "bad_request", "name must be text");
  if (disabled !== undefined && disabled !== null && typeof disabled !== "boolean") return fail(400, "bad_request", "disabled must be true or false");
  if (newCode !== undefined && newCode !== null && typeof newCode !== "boolean") return fail(400, "bad_request", "new_code must be true or false");
  const input: SaveInput = {
    id: (id as string | null | undefined) ?? null,
    name: typeof name === "string" ? name.trim() : null,
    disabled: (disabled as boolean | null | undefined) ?? null,
    newCode: newCode === true,
  };
  if (input.name !== null && input.name === "") return fail(400, "name_required", "Give the code a name");
  if (input.name !== null && [...input.name].length > NAME_MAX) return fail(400, "name_too_long", `A name is at most ${NAME_MAX} characters`);
  if (input.id === null && input.name === null) return fail(400, "name_required", "Give the code a name");
  if (input.id !== null && input.name === null && input.disabled === null && !input.newCode) {
    return fail(400, "bad_request", "Nothing to change");
  }
  return input;
}

type RpcAnswer = { ok: boolean; code?: string; outcome?: string; id?: string; name?: string; disabled?: boolean };

async function rpcSave(
  admin: SupabaseClient,
  placeId: string,
  input: SaveInput,
  codeHash: string | null,
  by: string,
): Promise<RpcAnswer> {
  const { data, error } = await admin.rpc("waiter_code_save", {
    p_place_id: placeId,
    p_id: input.id,
    p_name: input.name,
    p_code_hash: codeHash,
    p_disabled: input.disabled,
    p_by: by,
  });
  if (error) throw new Error(`waiter_code_save: ${error.message}`);
  return data as RpcAnswer;
}

async function activeCount(admin: SupabaseClient, placeId: string): Promise<number> {
  const { count, error } = await admin.from("place_waiter_codes").select("id", { count: "exact", head: true })
    .eq("place_id", placeId).is("disabled_at", null);
  if (error) throw new Error(`place_waiter_codes: ${error.message}`);
  return count ?? 0;
}

export type SaveResult =
  | { ok: true; outcome: "created" | "saved"; code: WaiterCodeRow; digits: string | null }
  | { ok: false; status: number; code: string; error: string };

const REFUSALS: Record<string, [number, string]> = {
  gone: [404, "No such waiter code"],
  name_required: [400, "Give the code a name"],
  name_too_long: [400, `A name is at most ${NAME_MAX} characters`],
  code_taken: [409, "Another active code now has these digits. Issue a new code for this name."],
  code_required: [500, "The code could not be made"],
};

/** Create or change one code. `digits` is the clear code on create and on
 *  new_code, and null otherwise; it is never logged or stored. */
export async function saveWaiterCode(
  admin: SupabaseClient,
  serviceKey: string,
  placeId: string,
  by: string,
  input: SaveInput,
  draw: () => string = drawWaiterCode,
): Promise<SaveResult> {
  if (!serviceKey) return { ok: false, status: 500, code: "server_misconfigured", error: "Server misconfigured" };
  const refuse = (code: string): SaveResult => {
    const [status, error] = REFUSALS[code] ?? [500, "The code could not be saved"];
    return { ok: false, status, code, error };
  };

  // Does this save leave one more active code? Then the cap applies.
  let addsActive = input.id === null && input.disabled !== true;
  if (input.id !== null) {
    const cur = await admin.from("place_waiter_codes").select("disabled_at")
      .eq("id", input.id).eq("place_id", placeId).maybeSingle();
    if (cur.error) throw new Error(`place_waiter_codes: ${cur.error.message}`);
    if (!cur.data) return refuse("gone");
    addsActive = (cur.data as { disabled_at: string | null }).disabled_at !== null && input.disabled === false;
  }
  if (addsActive && (await activeCount(admin, placeId)) >= WAITER_CODES_MAX) {
    return { ok: false, status: 409, code: "too_many", error: `A place holds at most ${WAITER_CODES_MAX} active codes. Disable one first.` };
  }

  const makesDigits = input.id === null || input.newCode;
  let answer: RpcAnswer | null = null;
  let digits: string | null = null;
  for (let i = 0; i < (makesDigits ? DRAWS : 1); i++) {
    digits = makesDigits ? draw() : null;
    const hash = digits === null ? null : await waiterCodeHash(serviceKey, placeId, digits);
    answer = await rpcSave(admin, placeId, input, hash, by);
    // Fresh digits that an active code holds are drawn again, never refused.
    if (!(makesDigits && answer.ok === false && answer.code === "code_taken")) break;
  }
  if (!answer || !answer.ok || !answer.id) return refuse(answer?.code ?? "unknown");

  const row = await admin.from("place_waiter_codes").select(COLUMNS).eq("id", answer.id).maybeSingle();
  if (row.error || !row.data) throw new Error(`place_waiter_codes: ${row.error?.message ?? "row missing after save"}`);
  return {
    ok: true,
    outcome: answer.outcome === "created" ? "created" : "saved",
    code: shape(row.data as DbRow),
    digits: makesDigits ? digits : null,
  };
}

/** business-waiter-code-save: access, manage, then the save. */
export async function waiterCodeSaveDoor(
  admin: SupabaseClient,
  serviceKey: string,
  user: AuthedUser,
  body: Record<string, unknown>,
): Promise<Response> {
  const placeId = body.place_id;
  if (!isUuid(placeId)) return fail(400, "bad_request", "place_id must be a Mesita place id");
  const access: PlaceAccess | Response = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  const input = readSaveInput(body);
  if (input instanceof Response) return input;

  const r = await saveWaiterCode(admin, serviceKey, placeId, user.id, input);
  // Who and what, never the digits.
  console.log("[business-waiter-code-save]", JSON.stringify({
    place_id: placeId,
    id: r.ok ? r.code.id : input.id,
    by: user.id,
    role: access.role,
    outcome: r.ok ? r.outcome : r.code,
    renamed: input.id !== null && input.name !== null,
    disabled: input.disabled,
    new_code: r.ok ? r.digits !== null : input.newCode,
  }));
  if (!r.ok) return fail(r.status, r.code, r.error);
  return json({ ok: true, outcome: r.outcome, waiter_code: r.code, ...(r.digits !== null ? { digits: r.digits } : {}) });
}
