// Apple Wallet's web service for the Rewards card (MESITA-7706).
//
// Wallet, not a person, calls these. A pass carries one address
// (webServiceURL) and Apple appends its own paths to it, so the five doors
// are one function, public-reward-pass-serve:
//
//   POST   v1/devices/<device>/registrations/<pass type>/<serial>   register
//   DELETE v1/devices/<device>/registrations/<pass type>/<serial>   unregister
//   GET    v1/devices/<device>/registrations/<pass type>            what changed
//   GET    v1/passes/<pass type>/<serial>                           the pass now
//   POST   v1/log                                                   Wallet's complaints
//
// The serial is the card's row. Register, unregister and the pass ask for
// "Authorization: ApplePass <token>", the token inside that card's pass
// (passAuthToken): it is checked for THAT serial, in constant time, before
// anything is read, so one card's token opens no other card and a forged one
// costs no database call. Then the card is read and its code epoch must be
// the token's: a pass made before the card's code was ended is refused.
//
// "What changed" carries no token: Apple sends none there. The device id it
// names is the one Wallet registered with, and the answer is only the
// serials of that device's own cards that changed.
//
// While Apple's secrets are missing every door answers 503 not_configured
// (pass-config.ts). Apple reads only the status of an answer, so a refusal
// here has no body.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CORS } from "../core/cors.ts";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { checkPassAuthToken } from "./card-code.ts";
import { requireCardSecret } from "./gate.ts";
import { applePass, type PassCtx, readPassCard } from "./pass-build.ts";
import { appleSigner } from "./pass-config.ts";
import type { Bytes } from "./pass-der.ts";
import { type MembershipRow, readMembership } from "./rewards.ts";

export const PKPASS_TYPE = "application/vnd.apple.pkpass";
/** A register body is one push token; Wallet's log is a few lines. */
const REGISTER_MAX_BYTES = 2_048;
export const LOG_MAX_BYTES = 16_384;

const DEVICE = /^[A-Za-z0-9._-]{8,128}$/;
const PUSH_TOKEN = /^[0-9A-Fa-f]{16,200}$/;

export type PassServiceDeps = {
  /** Apple's pass type, or the 503 while its secrets are not there. */
  passType: () => Promise<string | Response>;
  /** The key the tokens are made with, or the 503 while it is not set. */
  secret: () => string | Response;
  readMembership: (id: string) => Promise<MembershipRow | null>;
  /** True when this phone was not registered for this card before. */
  register: (deviceId: string, membershipId: string, pushToken: string) => Promise<boolean>;
  unregister: (deviceId: string, membershipId: string) => Promise<void>;
  /** The cards this phone holds a live pass of, and when each last changed. */
  devicePasses: (deviceId: string) => Promise<{ membershipId: string; updatedAt: string }[]>;
  /** The signed pass, or null when its place is gone. */
  pass: (m: MembershipRow, secret: string) => Promise<{ pkpass: Bytes; whole: boolean } | null>;
  log: (line: Record<string, unknown>) => void;
};

type Route =
  | { door: "register" | "unregister"; device: string; passType: string; serial: string }
  | { door: "changed"; device: string; passType: string }
  | { door: "pass"; passType: string; serial: string }
  | { door: "log" };

/** Which door a call is for; null for anything Apple's five do not cover. Pure. */
export function passRoute(method: string, pathname: string): Route | null {
  const at = pathname.lastIndexOf("/v1/");
  if (at < 0) return null;
  const parts = pathname.slice(at + 4).split("/").map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return "";
    }
  });
  if (parts.some((p) => p === "")) return null;
  if (parts[0] === "log" && parts.length === 1) return method === "POST" ? { door: "log" } : null;
  if (parts[0] === "passes" && parts.length === 3) return method === "GET" ? { door: "pass", passType: parts[1], serial: parts[2] } : null;
  if (parts[0] !== "devices" || parts[2] !== "registrations" || !DEVICE.test(parts[1])) return null;
  if (parts.length === 4) return method === "GET" ? { door: "changed", device: parts[1], passType: parts[3] } : null;
  if (parts.length !== 5) return null;
  if (method === "POST") return { door: "register", device: parts[1], passType: parts[3], serial: parts[4] };
  return method === "DELETE" ? { door: "unregister", device: parts[1], passType: parts[3], serial: parts[4] } : null;
}

const empty = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers: { ...CORS, "Cache-Control": "no-store", ...headers } });

/** The body, or null when it is longer than `max`: never more than that is read. */
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) {
    await req.body?.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  for (;;) {
    const next = await reader?.read();
    if (!next || next.done) break;
    size += next.value.length;
    if (size > max) {
      await reader?.cancel();
      return null;
    }
    chunks.push(next.value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** The card a call may touch, or the 401. The token is checked against the
 *  serial in the path before the card is read. */
async function cardOfToken(deps: PassServiceDeps, req: Request, serial: string): Promise<{ m: MembershipRow; secret: string } | Response> {
  const secret = deps.secret();
  if (secret instanceof Response) return secret;
  const token = /^ApplePass\s+(\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!isUuid(serial)) return empty(401);
  const id = serial.toLowerCase();
  const epoch = await checkPassAuthToken(secret, id, token);
  if (epoch === null) return empty(401);
  const m = await deps.readMembership(id);
  return m && m.code_epoch === epoch ? { m, secret } : empty(401);
}

async function register(deps: PassServiceDeps, req: Request, device: string, serial: string): Promise<Response> {
  const card = await cardOfToken(deps, req, serial);
  if (card instanceof Response) return card;
  const body = await readCapped(req, REGISTER_MAX_BYTES);
  let pushToken: unknown;
  try {
    pushToken = body && (JSON.parse(new TextDecoder().decode(body)) as { pushToken?: unknown })?.pushToken;
  } catch {
    pushToken = null;
  }
  if (typeof pushToken !== "string" || !PUSH_TOKEN.test(pushToken)) return empty(400);
  const created = await deps.register(device, card.m.id, pushToken.toLowerCase());
  deps.log({ door: "register", created });
  return empty(created ? 201 : 200);
}

async function unregister(deps: PassServiceDeps, req: Request, device: string, serial: string): Promise<Response> {
  const card = await cardOfToken(deps, req, serial);
  if (card instanceof Response) return card;
  await deps.unregister(device, card.m.id);
  deps.log({ door: "unregister" });
  return empty(200);
}

/** The tag is the newest change this phone has heard of, in milliseconds. */
async function changed(deps: PassServiceDeps, req: Request, device: string): Promise<Response> {
  const raw = new URL(req.url).searchParams.get("passesUpdatedSince") ?? "";
  const since = /^\d{1,15}$/.test(raw) ? Number(raw) : 0;
  const passes = (await deps.devicePasses(device)).map((p) => ({ serial: p.membershipId, at: Date.parse(p.updatedAt) })).filter((p) => p.at > since);
  if (passes.length === 0) return empty(204);
  return json({ serialNumbers: passes.map((p) => p.serial), lastUpdated: String(Math.max(...passes.map((p) => p.at))) });
}

async function latestPass(deps: PassServiceDeps, req: Request, serial: string): Promise<Response> {
  const card = await cardOfToken(deps, req, serial);
  if (card instanceof Response) return card;
  // HTTP dates count whole seconds.
  const changedAt = Math.floor(Date.parse(card.m.updated_at ?? "") / 1000) * 1000;
  const since = Date.parse(req.headers.get("if-modified-since") ?? "");
  if (Number.isFinite(changedAt) && Number.isFinite(since) && changedAt <= since) return empty(304);
  const built = await deps.pass(card.m, card.secret);
  if (!built) return empty(404);
  return new Response(built.pkpass, {
    status: 200,
    headers: {
      ...CORS,
      "Content-Type": PKPASS_TYPE,
      "Cache-Control": "no-store",
      // A pass that went out without its picture is not one to keep.
      ...(built.whole && Number.isFinite(changedAt) ? { "Last-Modified": new Date(changedAt).toUTCString() } : {}),
    },
  });
}

/** Wallet posts what went wrong on the phone. Anyone can post here, so the
 *  log takes how much arrived and never a word of it. */
async function logDoor(deps: PassServiceDeps, req: Request): Promise<Response> {
  const body = await readCapped(req, LOG_MAX_BYTES);
  if (!body) return empty(413);
  let entries = 0;
  try {
    const logs = (JSON.parse(new TextDecoder().decode(body)) as { logs?: unknown })?.logs;
    entries = Array.isArray(logs) ? logs.length : 0;
  } catch {
    // Not JSON: still only counted.
  }
  deps.log({ door: "log", entries, bytes: body.length });
  return empty(200);
}

/** public-reward-pass-serve, whole. */
export async function servePassService(deps: PassServiceDeps, req: Request): Promise<Response> {
  const route = passRoute(req.method, new URL(req.url).pathname);
  if (!route) return empty(404);
  const passType = await deps.passType();
  if (passType instanceof Response) return passType;
  if (route.door === "log") return await logDoor(deps, req);
  // A pass of another type is not Mesita's: the same answer as a wrong token.
  if (route.passType !== passType) return empty(route.door === "changed" ? 204 : 401);
  switch (route.door) {
    case "register":
      return await register(deps, req, route.device, route.serial);
    case "unregister":
      return await unregister(deps, req, route.device, route.serial);
    case "changed":
      return await changed(deps, req, route.device);
    case "pass":
      return await latestPass(deps, req, route.serial);
  }
}

type DeviceRow = { membership_id: string; code_epoch: number; reward_memberships: { code_epoch: number; updated_at: string } | { code_epoch: number; updated_at: string }[] | null };

/** The live registrations of one phone or one card: those made under the card's code epoch as it is now. */
export async function readPassDevices(admin: SupabaseClient, by: { deviceId: string } | { membershipId: string }) {
  const q = admin.from("reward_pass_devices").select("device_id, membership_id, push_token, code_epoch, reward_memberships(code_epoch, updated_at)");
  const { data, error } = await ("deviceId" in by ? q.eq("device_id", by.deviceId) : q.eq("membership_id", by.membershipId)).limit(200);
  if (error) throw new Error(`reward_pass_devices_read: ${error.message}`);
  return ((data ?? []) as unknown as (DeviceRow & { device_id: string; push_token: string })[]).flatMap((r) => {
    const card = Array.isArray(r.reward_memberships) ? r.reward_memberships[0] : r.reward_memberships;
    return card && card.code_epoch === r.code_epoch ? [{ deviceId: r.device_id, membershipId: r.membership_id, pushToken: r.push_token, updatedAt: card.updated_at }] : [];
  });
}

/** The doors against the database and Apple's secrets. */
export function passServiceDeps(ctx: PassCtx): PassServiceDeps {
  const { fnName, admin } = ctx;
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data;
  };
  return {
    passType: async () => {
      const signer = await appleSigner(fnName);
      return signer instanceof Response ? signer : signer.passTypeId;
    },
    secret: () => requireCardSecret(fnName),
    readMembership: (id) => readMembership(admin, { id }),
    register: async (deviceId, membershipId, pushToken) => (await rpc("reward_pass_device_register", { p_device_id: deviceId, p_membership_id: membershipId, p_push_token: pushToken })) === "created",
    unregister: async (deviceId, membershipId) => {
      await rpc("reward_pass_device_unregister", { p_device_id: deviceId, p_membership_id: membershipId });
    },
    devicePasses: (deviceId) => readPassDevices(admin, { deviceId }),
    pass: async (m, secret) => {
      const signer = await appleSigner(fnName);
      if (signer instanceof Response) throw new Error("reward_pass: Apple's secrets went away mid-call");
      const read = await readPassCard(admin, m, secret);
      return read && await applePass(ctx, signer, secret, m, read);
    },
    log: (line) => console.log(`[${fnName}]`, JSON.stringify(line)),
  };
}
