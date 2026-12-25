import { readSupabaseEnv } from "./supabase/env";
import type { ServerSupabase } from "./supabase/server";
import type { Wallet } from "./wallet";

// Server only: the guest's card as a wallet pass, from
// consumer-reward-pass-get. Apple's answer is the pass file itself, so this
// reads bytes where callEF reads JSON. Every rule is the function's.

const REGION = "us-west-2";
const TIMEOUT_MS = 25_000;
const PKPASS = "application/vnd.apple.pkpass";

export type PassAnswer = { kind: "pkpass"; bytes: ArrayBuffer } | { kind: "url"; url: string } | { kind: "failed"; code: string | null };

export async function readPass(as: ServerSupabase, place: string, wallet: Wallet): Promise<PassAnswer> {
  const { url, publishableKey } = readSupabaseEnv();
  const token = (await as.auth.getSession()).data.session?.access_token;
  if (!token) return { kind: "failed", code: "sign_in" };
  try {
    const res = await fetch(`${url}/functions/v1/consumer-reward-pass-get?forceFunctionRegion=${REGION}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: publishableKey, Authorization: `Bearer ${token}` },
      body: JSON.stringify({ place_id: place, wallet }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok && wallet === "apple" && res.headers.get("content-type")?.startsWith(PKPASS)) return { kind: "pkpass", bytes: await res.arrayBuffer() };
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    // Only Google's own save page is a place to send a guest.
    if (res.ok && wallet === "google" && typeof data?.url === "string" && data.url.startsWith("https://pay.google.com/")) return { kind: "url", url: data.url };
    const code = typeof data?.code === "string" ? data.code : null;
    console.error("[rewards] consumer-reward-pass-get", { wallet, status: res.status, code, request_id: data?.request_id ?? null });
    return { kind: "failed", code };
  } catch (err) {
    console.error("[rewards] consumer-reward-pass-get did not answer", err instanceof Error ? err.name : "unknown");
    return { kind: "failed", code: null };
  }
}
