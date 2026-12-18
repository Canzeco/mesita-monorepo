// admin-api-health-check · run the probes (MESITA-5448): one isolated
// probe per provider, concurrently, each turned into one ProbeResult.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { PROBES } from "./api-health-probes.ts";
import {
  errorLine,
  firstKey,
  firstKeyedSecret,
  PROBE_TIMEOUT_MS,
  type ProbeCtx,
  type ProbeResult,
  type ProbeSpec,
} from "./api-health-kit.ts";

async function runProbe(
  spec: ProbeSpec,
  keys: Record<string, string | undefined>,
  ctx: ProbeCtx,
): Promise<ProbeResult> {
  const base = {
    id: spec.id,
    label: spec.label,
    impact: spec.impact,
    envKeys: spec.envKeys,
  };

  // A probe with no key at all (Expo push takes none) always runs.
  if (spec.envKeys.length > 0 && !firstKey(keys, spec.envKeys)) {
    return {
      ...base,
      verdict: "unconfigured",
      httpStatus: null,
      latencyMs: null,
      detail: `No secret set for ${spec.envKeys.join(" / ")}.`,
    };
  }

  const started = Date.now();
  try {
    const { res, detail, verdict: verdictOf, failDetail } = await spec.run(
      keys,
      ctx,
    );
    const latencyMs = Date.now() - started;
    const raw = await res.text();
    let body: unknown = null;
    try {
      body = JSON.parse(raw);
    } catch {
      body = null;
    }

    if (res.ok) {
      return {
        ...base,
        // A 2xx means "the vendor answered", not "the vendor works". A probe
        // that knows better (out of credits, balance unverifiable) says so.
        verdict: verdictOf?.(body) ?? "ok",
        httpStatus: res.status,
        latencyMs,
        detail: detail(body),
      };
    }

    // 401/403 = the key itself is rejected; 402/429 = billing or throttling.
    // Both are "down" for our purposes, but the status code tells them apart
    // and the vendor's message is usually more useful than any wording we'd
    // invent — unless the probe knows it misleads (failDetail).
    const vendorLine = errorLine(body, raw);
    return {
      ...base,
      verdict: res.status === 429 ? "degraded" : "down",
      httpStatus: res.status,
      latencyMs,
      detail: failDetail?.(body, res.status, vendorLine) ?? vendorLine,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const aborted = err instanceof DOMException && err.name === "AbortError";
    return {
      ...base,
      verdict: "down",
      httpStatus: null,
      latencyMs,
      detail: aborted
        ? `No response within ${PROBE_TIMEOUT_MS / 1000}s.`
        : err instanceof Error
        ? err.message
        : "Probe threw a non-Error.",
    };
  }
}

/** The sweep: `requested` null runs every probe. */
export async function checkApiHealth(
  admin: SupabaseClient,
  requested: string[] | null,
): Promise<Response> {
  // No explicit list → EVERY probe, billed ones included. The page's one Run
  // button names them all anyway; this is the same answer for any other caller.
  const selected = requested
    ? PROBES.filter((p) => requested.includes(p.id))
    : PROBES;

  if (selected.length === 0) {
    return json({ ok: false, error: "No known providers selected." }, 400);
  }

  // Read every secret once, up front — probes receive a plain record and never
  // touch Deno.env themselves, which keeps them trivially unit-testable.
  const keyNames = [...new Set(PROBES.flatMap((p) => p.envKeys))];
  const keys: Record<string, string | undefined> = {};
  for (const n of keyNames) keys[n] = Deno.env.get(n);
  // Not a secret a probe is gated on: the email probe says who it sends as.
  keys.EMAIL_FROM = Deno.env.get("EMAIL_FROM");

  // ElevenLabs: EF secrets often hold the key *id* (hex), not sk_. Prefer env
  // sk_, else Vault via service_elevenlabs_api_key (same fallback as product EFs).
  {
    const elEnv = firstKeyedSecret(
      keys,
      ["ELEVENLABS_KEY", "ELEVEN_KEY"],
      (v) => v.startsWith("sk_"),
    );
    if (!elEnv?.startsWith("sk_")) {
      const { data: vaultKey, error: vaultErr } = await admin.rpc(
        "service_elevenlabs_api_key",
      );
      if (
        !vaultErr &&
        typeof vaultKey === "string" &&
        vaultKey.startsWith("sk_")
      ) {
        keys.ELEVENLABS_KEY = vaultKey;
      }
    }
  }

  // Probes are mutually independent by construction — run them concurrently so
  // one slow vendor cannot stretch the whole sweep.
  const ctx: ProbeCtx = { admin, supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "" };
  const results = await Promise.all(selected.map((p) => runProbe(p, keys, ctx)));

  return json({
    ok: true,
    checkedAt: new Date().toISOString(),
    results,
  });
}
