// Shared ElevenLabs Conversational AI ("Convai" / ElevenAgents) client for the
// Reservationist. The agent itself is created + tuned in ElevenLabs; these helpers
// let our EFs resolve the agent's imported Twilio number and place an outbound
// reservation call with per-call dynamic variables.
//
// Auth: header `xi-api-key: <ELEVENLABS_KEY>` on every call (plain fetch).
// Only ELEVENLABS_KEY is strictly required — the agent id and the outbound line
// default to the Reservationist wiring and are env-overridable.

import { phoneDigits } from "../../core/phone.ts";

export const EL_BASE = "https://api.elevenlabs.io";

// Fallback agent = eleven-a1 (es-mx) · c2b outbound booker. The old single
// donor ("XD" / agent_2201kxsktw0me9rb2kdtqerrgzha) was deleted — the fleet
// is the only agents in the workspace.
const DEFAULT_AGENT_ID = "agent_0101kyjcfjecfk69ty20rmcf12gn";

// ONE LINE PER AUDIENCE. The fleet has two inbound agents — a4 answers places,
// a3 answers guests — and an imported ElevenLabs number binds to exactly one
// of them, so a single shared line can only ever serve one side (the other
// hears "no Mesita account with this number"). Two lines also mean a place and
// a guest each save a DIFFERENT caller ID, so a callback routes on the dialed
// number instead of a caller-ID lookup that can't resolve an owner who is also
// a Mesita consumer on the same handset.
//
// The consumer line falls back to the business line, so nothing breaks before
// the number is bought and ELEVENLABS_CONSUMER_FROM_NUMBER is set — the
// cutover is one secret, not a deploy.
const DEFAULT_FROM_NUMBER = "+16282960710";

export function elevenLabsKey(): string | null {
  // Canonical name ELEVENLABS_KEY; ELEVEN_KEY accepted (the name the secret was
  // first created under in the dashboard). Prefer a value that looks like a
  // real API key (sk_…) over a key *id* — operators have pasted the id into
  // one of the two names while the sk_ lived in the other.
  const candidates = ["ELEVENLABS_KEY", "ELEVEN_KEY"]
    .map((n) => Deno.env.get(n)?.trim())
    .filter((v): v is string => !!v);
  if (candidates.length === 0) return null;
  return candidates.find((v) => v.startsWith("sk_")) ?? candidates[0];
}

/** Vault fallback when EF secrets hold an ElevenLabs key *id* instead of sk_. */
async function elevenLabsKeyFromVault(): Promise<string | null> {
  const url = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return null;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/service_elevenlabs_api_key`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    if (!r.ok) return null;
    const data: unknown = await r.json();
    return typeof data === "string" && data.startsWith("sk_") ? data : null;
  } catch {
    return null;
  }
}

/**
 * Resolve a usable ElevenLabs API key. Prefers Deno.env sk_ values, then the
 * `elevenlabs_api_key` Vault secret via `service_elevenlabs_api_key()` (service
 * role only). Use this at call sites — sync `elevenLabsKey()` alone will return
 * a key id when that's all EF secrets contain.
 */
export async function resolveElevenLabsKey(): Promise<string | null> {
  const envKey = elevenLabsKey();
  if (envKey?.startsWith("sk_")) return envKey;
  const fromVault = await elevenLabsKeyFromVault();
  if (fromVault) return fromVault;
  return envKey;
}

export function reservationAgentId(): string {
  return Deno.env.get("ELEVENLABS_AGENT_ID")?.trim() || DEFAULT_AGENT_ID;
}

/** Mesita's one reservations number (MESITA-3974): a1 dials places and a2
 *  dials guests from it, and the inbound agent (a3) answers it, so whoever
 *  Mesita called can call back and be recognised by their number. */
export function reservationFromNumber(): string {
  return Deno.env.get("ELEVENLABS_FROM_NUMBER")?.trim() || DEFAULT_FROM_NUMBER;
}

/** The number Mesita dials guests from: the same one number (MESITA-3974). */
export function consumerFromNumber(): string {
  return reservationFromNumber();
}

/** The old guest-facing line, if it was ever set. Nothing dials from it; it
 *  stays bound to the inbound agent so a guest who saved it can still call. */
export function legacyGuestLine(): string | null {
  const v = Deno.env.get("ELEVENLABS_CONSUMER_FROM_NUMBER")?.trim() ?? "";
  return v && v !== reservationFromNumber() ? v : null;
}

export function elHeaders(key: string): HeadersInit {
  return { "xi-api-key": key, "Content-Type": "application/json" };
}

/** Compare key for imported ElevenLabs numbers — digits only (shared phone.ts). */
function normalizeNumber(s: string): string {
  return phoneDigits(s);
}

/**
 * Resolve the ElevenLabs `phone_number_id` for our imported outbound Twilio line.
 * GET /v1/convai/phone-numbers returns an array; we match on the E.164 number.
 */
export async function resolvePhoneNumberId(
  key: string,
  fromNumber: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  let r: Response;
  try {
    r = await fetch(`${EL_BASE}/v1/convai/phone-numbers`, { headers: elHeaders(key) });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "phone-numbers fetch failed" };
  }
  if (!r.ok) return { ok: false, error: `phone-numbers HTTP ${r.status}` };
  let list: unknown;
  try {
    list = await r.json();
  } catch {
    return { ok: false, error: "phone-numbers returned non-JSON" };
  }
  if (!Array.isArray(list)) return { ok: false, error: "phone-numbers not an array" };

  const target = normalizeNumber(fromNumber);
  for (const item of list) {
    const o = item as Record<string, unknown>;
    if (
      typeof o.phone_number === "string" &&
      normalizeNumber(o.phone_number) === target &&
      typeof o.phone_number_id === "string"
    ) {
      return { ok: true, id: o.phone_number_id };
    }
  }
  return {
    ok: false,
    error: `no imported ElevenLabs number matches ${fromNumber} — import it in the ElevenLabs console first`,
  };
}

/**
 * Read one Convai conversation — GET /v1/convai/conversations/{id}. The body
 * has the same shape as the post-call webhook's `data`, so
 * readConversation (_shared/reservations/reservation-call-outcome.ts) reads both. Only
 * the retry cron calls this now: once per sweep for a placed call whose
 * outcome is still owed 10 min after its claim (MESITA-3618).
 */
export async function fetchConversation(
  key: string,
  conversationId: string,
): Promise<{ ok: true; body: unknown } | { ok: false; error: string }> {
  let r: Response;
  try {
    r = await fetch(
      `${EL_BASE}/v1/convai/conversations/${encodeURIComponent(conversationId)}`,
      { headers: elHeaders(key) },
    );
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "conversation fetch failed" };
  }
  if (!r.ok) return { ok: false, error: `conversation HTTP ${r.status}` };
  try {
    return { ok: true, body: await r.json() };
  } catch {
    return { ok: false, error: "conversation returned non-JSON" };
  }
}

export type OutboundCallResult =
  | { ok: true; conversationId: string | null; callSid: string | null }
  | { ok: false; error: string; httpStatus: number | null };

/**
 * Place an outbound Convai call over the agent's Twilio number.
 * POST /v1/convai/twilio/outbound-call. Returns quickly with the conversation_id
 * (the join key for the post-call webhook); it does NOT wait for the call to end.
 *
 * Only dynamic variables ride along. What the agent says is synced from
 * _shared/reservations/reservationist/; no per-call prompt override is ever sent (a
 * non-whitelisted override is accepted at placement and then killed at
 * initiation — the callee hears an immediate hang-up; MESITA-757).
 */
/**
 * The number as the dialler takes it: "+" and digits only. A place's Google
 * phone is stored spaced ("+52 81 8335 6200", all 247 live places), and the
 * owner-typed one may carry dashes or parentheses (MESITA-4143). A guest's
 * phone comes from Supabase Auth as bare international digits
 * ("5215512345678", no "+"), so 11+ digits get the "+"; 10 digits are a
 * Mexican number without its code (MESITA-4149, the guest plays the place).
 */
export function dialable(raw: string): string {
  const t = raw.trim();
  const digits = t.replace(/\D/g, "");
  if (!digits) return "";
  if (t.startsWith("+") || digits.length >= 11) return `+${digits}`;
  if (digits.length === 10) return `+52${digits}`;
  return digits;
}

export async function placeOutboundCall(
  key: string,
  input: {
    agentId: string;
    agentPhoneNumberId: string;
    toNumber: string;
    dynamicVariables: Record<string, string | number | boolean>;
  },
): Promise<OutboundCallResult> {
  let r: Response;
  try {
    r = await fetch(`${EL_BASE}/v1/convai/twilio/outbound-call`, {
      method: "POST",
      headers: elHeaders(key),
      body: JSON.stringify({
        agent_id: input.agentId,
        agent_phone_number_id: input.agentPhoneNumberId,
        to_number: dialable(input.toNumber),
        conversation_initiation_client_data: { dynamic_variables: input.dynamicVariables },
      }),
    });
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "outbound-call fetch failed",
      httpStatus: null,
    };
  }
  let body: unknown;
  try {
    body = await r.json();
  } catch {
    return { ok: false, error: `outbound-call returned non-JSON (HTTP ${r.status})`, httpStatus: r.status };
  }
  if (!r.ok) {
    const detail = (body as { detail?: { message?: string } | string } | null)?.detail;
    const msg = typeof detail === "string" ? detail : detail?.message ?? `outbound-call HTTP ${r.status}`;
    return { ok: false, error: msg, httpStatus: r.status };
  }
  const b = body as Record<string, unknown>;
  return {
    ok: true,
    conversationId: typeof b.conversation_id === "string" ? b.conversation_id : null,
    callSid: typeof b.callSid === "string" ? b.callSid : null,
  };
}
