import { readSupabaseEnv } from "./supabase/env";
import type { ServerSupabase } from "./supabase/server";

// Server only: one call to an Edge Function as the guest, or signed out with
// the publishable key. Every rule is the function's; this reads its answer.

const REGION = "us-west-2";
const TIMEOUT_MS = 10_000;

export type EfAnswer =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; code: string | null; data: Record<string, unknown> | null };

/** `as` null asks signed out. Status 0 is no answer at all. */
export async function callEF(as: ServerSupabase | null, fn: string, body: Record<string, unknown>): Promise<EfAnswer> {
  const { url, publishableKey } = readSupabaseEnv();
  const token = as ? (await as.auth.getSession()).data.session?.access_token : null;
  if (as && !token) return { ok: false, status: 401, code: "sign_in", data: null };
  try {
    const res = await fetch(`${url}/functions/v1/${fn}?forceFunctionRegion=${REGION}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: publishableKey, Authorization: `Bearer ${token ?? publishableKey}` },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok && data?.ok === true) return { ok: true, data };
    const code = typeof data?.code === "string" ? data.code : null;
    if (res.status >= 500) console.error(`[rewards] ${fn}`, { status: res.status, code, request_id: data?.request_id ?? null });
    return { ok: false, status: res.status, code, data };
  } catch (err) {
    console.error(`[rewards] ${fn} did not answer`, err instanceof Error ? err.name : "unknown");
    return { ok: false, status: 0, code: null, data: null };
  }
}
