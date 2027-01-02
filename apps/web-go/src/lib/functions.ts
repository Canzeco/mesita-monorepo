import { readSupabaseEnv } from "./supabase/env";

// Server only. Every Edge Function Go calls goes through here: the browser
// talks to this site alone (CLAUDE.md).

export type Answer<T> =
  | { ok: true; data: T }
  /** `status` 0: no answer at all. */
  | { ok: false; status: number; code: string | null; requestId: string | null; message?: string | null; body?: Record<string, unknown> | null };

type CallOptions = {
  timeoutMs?: number;
  /** The visitor's address, sent with Go's proof (GO_SERVER_SECRET): the
   *  function counts it instead of this server's. */
  visitor?: string | null;
  /** The signed-in person's access token; without it nobody is. */
  access?: string;
};

export async function callFunction<T>(name: string, body: unknown, { timeoutMs = 8_000, visitor, access }: CallOptions = {}): Promise<Answer<T>> {
  const { url, publishableKey } = readSupabaseEnv();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    apikey: publishableKey,
    Authorization: `Bearer ${access ?? publishableKey}`,
  };
  const secret = process.env.GO_SERVER_SECRET?.trim();
  if (visitor !== undefined && secret) {
    headers["x-go-secret"] = secret;
    headers["x-go-visitor"] = visitor ?? "";
  }
  try {
    const res = await fetch(`${url}/functions/v1/${name}?forceFunctionRegion=us-west-2`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await res.json()) as ({ ok?: boolean; code?: unknown; request_id?: unknown; error?: unknown } & T) | null;
    if (res.ok && data?.ok === true) return { ok: true, data };
    const refusal = {
      ok: false as const,
      status: res.status,
      code: typeof data?.code === "string" ? data.code : null,
      requestId: typeof data?.request_id === "string" ? data.request_id : null,
      message: typeof data?.error === "string" ? data.error : null,
      body: data as Record<string, unknown> | null,
    };
    console.error(`[go] ${name} refused`, JSON.stringify({ status: refusal.status, code: refusal.code, request_id: refusal.requestId }));
    return refusal;
  } catch (err) {
    console.error(`[go] ${name} did not answer`, err instanceof Error ? err.name : "unknown");
    return { ok: false, status: 0, code: null, requestId: null };
  }
}
