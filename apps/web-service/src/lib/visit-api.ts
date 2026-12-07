// The calls this app makes, with plain fetch: supabase-js has no session to
// carry. /pay and /bill sign in through service-sign-in at the scan and keep
// the staff key in the tab's sessionStorage (bill-api.ts); /proof needs no
// sign-in, its token in the URL is the key (MESITA-3304). A refusal's words are the server's. The two
// NEXT_PUBLIC_SUPABASE_ variables are public and the build bakes them in, so
// changing one in Vercel needs a new build, and only a commit under
// apps/web-service makes one.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let realtime: SupabaseClient | null = null;
/** The page's one Supabase client, for Realtime only (MESITA-5812): the
 *  publishable key and no session, so it can join a PUBLIC topic it was
 *  given (a bill's `bill:<channel_key>`) and nothing else. It never reads
 *  the database: every read is an Edge Function through `post`. Throws
 *  when the build carries no URL or key; the caller then polls. */
export function realtimeClient(): SupabaseClient {
  if (realtime) return realtime;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("no Supabase URL or publishable key in this build");
  realtime = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return realtime;
}

/** What Mesita received, read by the proof's token. Never who paid. */
export type Proof = {
  place: { name: string | null };
  amount_cents: number;
  /** Lowercase ISO 4217 ("mxn"). */
  currency: string;
  paid_at: string;
  /** paid, refunded, partly_refunded. */
  status: string;
  /** When staff first marked it seen; set means "Already seen". */
  seen_at: string | null;
  /** The server's clock at the read: the page's ticking clock starts here. */
  server_time: string;
  test_mode: boolean;
  ticket: string | null;
};

/** A refusal. `invalid` means the server read the token and refused it (no
 *  such proof); anything else is a failure to check, which staff retry. The
 *  page words it from its own catalog. */
export class VisitError extends Error {
  constructor(
    readonly code: string | null,
    readonly invalid: boolean,
  ) {
    super(invalid ? "invalid" : "failed");
  }
}

async function call<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { res, data } = await post(name, body);
  if (res === null) throw new VisitError(null, false);
  if (data?.ok) return data as T;
  const code = typeof data?.code === "string" ? data.code : null;
  // 404 gone and 400 (not a token) both mean this QR is no proof.
  throw new VisitError(code, code === "gone" || res.status === 400 || res.status === 404);
}

export function getProof(token: string): Promise<Proof> {
  return call<Proof>("service-proof-get", { token });
}

export function markProofSeen(token: string): Promise<{ seen_at: string; already?: boolean }> {
  return call<{ seen_at: string; already?: boolean }>("service-proof-seen-mark", { token });
}

/** One Edge Function call, for this file and bill-api.ts. It gives up after
 *  8 seconds (MESITA-6141), so a hung read ends as a failed one (`res` null)
 *  and never stalls a loop. `keepalive` (MESITA-5940) lets a call made as the page leaves the screen
 *  outlive it. */
export async function post(name: string, body: Record<string, unknown>, opts: { keepalive?: boolean } = {}): Promise<{ res: Response | null; data: Record<string, unknown> | null }> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      keepalive: opts.keepalive === true,
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/json",
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
      },
      body: JSON.stringify(body),
    });
    return { res, data: (await res.json().catch(() => null)) as Record<string, unknown> | null };
  } catch {
    return { res: null, data: null };
  }
}
