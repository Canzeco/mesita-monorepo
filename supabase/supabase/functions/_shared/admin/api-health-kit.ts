// admin-api-health-check · the probe kit (MESITA-5448): the result shapes,
// secret cleaning, body readers, the timed fetch and the error line every
// per-provider probe in api-health-probes.ts shares.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

// How long any single probe may take before we call it dead. Vendors that are
// merely slow are still a problem worth surfacing, so this is deliberately
// tighter than the EF's own wall-clock budget.
export const PROBE_TIMEOUT_MS = 8_000;

export type Verdict = "ok" | "degraded" | "down" | "unconfigured";

export type ProbeResult = {
  id: string;
  label: string;
  /** What breaks in the product when this provider is down. */
  impact: string;
  verdict: Verdict;
  /** Env var names this probe read, so a missing secret is self-describing. */
  envKeys: string[];
  httpStatus: number | null;
  latencyMs: number | null;
  /** One-line human summary — the balance, the plan, or the error. */
  detail: string;
};

/** What a probe that reads Mesita's own state is handed (MESITA-5565). */
export type ProbeCtx = { admin: SupabaseClient; supabaseUrl: string };

export type ProbeSpec = {
  id: string;
  label: string;
  impact: string;
  envKeys: string[];
  run: (
    keys: Record<string, string | undefined>,
    ctx: ProbeCtx,
  ) => Promise<{
    res: Response;
    detail: (body: unknown) => string;
    /**
     * Downgrade a 2xx. A reachable vendor is not the same as a WORKING one:
     * ElevenLabs answers `/convai/agents` perfectly while the account is out
     * of credits and every call dies on answer. Without this the card reads
     * "Healthy" during a total outage, which is worse than having no card.
     */
    verdict?: (body: unknown) => Verdict | null;
    /**
     * Explain a non-2xx when the vendor's own words mislead — Twilio says
     * "authentication failed" for a suspended account. `vendorLine` is the
     * vendor's line, for evidence. Null falls back to that line alone.
     */
    failDetail?: (
      body: unknown,
      status: number,
      vendorLine: string,
    ) => string | null;
  }>;
};

/** Strip paste noise operators often leave in dashboard secrets. */
export function cleanSecret(raw: string): string {
  let s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  // BOM / zero-width / newlines that survive a dashboard paste.
  s = s.replace(/^\uFEFF/, "").replace(/[\u200B-\u200D\uFEFF]/g, "");
  s = s.replace(/\r?\n/g, "").trim();
  return s;
}

/** First non-empty env var among `names` — tolerates the ELEVEN_KEY/ELEVENLABS_KEY drift. */
export function firstKey(
  keys: Record<string, string | undefined>,
  names: string[],
): string | undefined {
  for (const n of names) {
    const v = keys[n];
    if (v && v.trim()) return cleanSecret(v);
  }
  return undefined;
}

/**
 * Prefer a secret that looks like a real vendor API key over a key *id*.
 * ElevenLabs in particular rejects key ids with "API key ID used as API key"
 * when ELEVENLABS_KEY holds the id and ELEVEN_KEY holds the sk_ value (or
 * the other way around) — take the sk_ one.
 */
export function firstKeyedSecret(
  keys: Record<string, string | undefined>,
  names: string[],
  looksLikeKey: (v: string) => boolean,
): string | undefined {
  const candidates: string[] = [];
  for (const n of names) {
    const v = keys[n];
    if (v && v.trim()) candidates.push(cleanSecret(v));
  }
  return candidates.find(looksLikeKey) ?? candidates[0];
}

export function num(body: unknown, ...path: string[]): number | null {
  let cur: unknown = body;
  for (const seg of path) {
    if (!cur || typeof cur !== "object") return null;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return typeof cur === "number" ? cur : null;
}

/** First numeric hit across alternate paths (snake_case vs camelCase drift). */
export function numAny(
  body: unknown,
  paths: string[][],
): number | null {
  for (const path of paths) {
    const v = num(body, ...path);
    if (v !== null) return v;
  }
  return null;
}

export function str(body: unknown, ...path: string[]): string | null {
  let cur: unknown = body;
  for (const seg of path) {
    if (!cur || typeof cur !== "object") return null;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return typeof cur === "string" ? cur : null;
}

export async function timedFetch(url: string, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Squeeze a vendor's error body into one readable line. */
export function errorLine(body: unknown, raw: string): string {
  // ElevenLabs nests under detail.message; Stripe/OpenAI under error.message.
  const msg = str(body, "error", "message") ??
    str(body, "detail", "message") ??
    str(body, "error") ??
    str(body, "message") ??
    str(body, "detail");
  const line = (msg ?? raw).trim();
  return line.length > 220
    ? `${line.slice(0, 220)}…`
    : line || "No error body.";
}
