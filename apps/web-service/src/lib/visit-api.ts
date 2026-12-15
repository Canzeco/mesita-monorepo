// The page's one door to the Edge Functions, `post`, with plain fetch:
// supabase-js has no session to carry. /pay and /bill sign in through
// service-sign-in at the scan and keep the staff key in the tab's
// sessionStorage (bill-api.ts); /proof needs no sign-in, its token in the URL
// is the key (this file). The two NEXT_PUBLIC_SUPABASE_ variables are public
// and the build bakes them in, so changing one in Vercel needs a new build,
// and only a commit under apps/web-service or packages/place-profile makes
// one.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let realtime: SupabaseClient | null = null;
/** The page's one Supabase client, for Realtime only: the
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

/** A proof door's refusal. `invalid` means the server read the token and
 *  refused it (no such proof); anything else is a failure to check, which
 *  staff retry. The page words it from its own catalog. */
export class VisitError extends Error {
  constructor(
    readonly code: string | null,
    readonly invalid: boolean,
  ) {
    super(invalid ? "invalid" : "failed");
  }
}

/** One proof door: its answer, or a thrown VisitError. */
async function call<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { res, data } = await post(name, body);
  if (res === null) throw new VisitError(null, false);
  if (data?.ok) return data as T;
  const code = typeof data?.code === "string" ? data.code : null;
  // 404 gone and 400 (not a token) both mean this QR is no proof.
  throw new VisitError(code, code === "gone" || res.status === 400 || res.status === 404);
}

/** The proof its token names. */
export function getProof(token: string): Promise<Proof> {
  return call<Proof>("service-proof-get", { token });
}

/** Stamps the proof seen once. `already`: another phone stamped it first, and
 *  `seen_at` is that first stamp. */
export function markProofSeen(token: string): Promise<{ seen_at: string; already?: boolean }> {
  return call<{ seen_at: string; already?: boolean }>("service-proof-seen-mark", { token });
}

/** One Edge Function call, for this file and bill-api.ts, with the
 *  publishable key and no session. It gives up after 8 seconds, so a hung
 *  read ends as a failed one (`res` null) and never stalls a loop.
 *  `keepalive` lets a call made as the page leaves the screen outlive it.
 *  `data` is null when the body is not JSON. */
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
