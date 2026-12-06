// The calls this app makes, with plain fetch: supabase-js has no session to
// carry. /pay and /bill sign in through service-sign-in at the scan and keep
// the staff key in the tab's sessionStorage (bill-api.ts); /proof needs no
// sign-in, its token in the URL is the key (MESITA-3304). A refusal's words are the server's. The two
// NEXT_PUBLIC_SUPABASE_ variables are public and the build bakes them in, so
// changing one in Vercel needs a new build, and only a commit under
// apps/web-visit makes one.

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
 *  such proof); anything else is a failure to check, which staff retry. */
export class VisitError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    readonly invalid: boolean,
  ) {
    super(message);
  }
}

/** What a refusal says, per page. */
type Words = { invalid: string; failed: string };
const PROOF_WORDS: Words = {
  invalid: "This proof is not valid. Ask the guest to show it again.",
  failed: "Couldn't check this proof. Try again.",
};
/** A page older than the server it talks to (the 409 `reload` answer). */
const RELOAD_WORDS = "This page changed. Reload it.";

async function call<T>(name: string, body: Record<string, unknown>, words: Words = PROOF_WORDS): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new VisitError(words.failed, null, false);
  }
  const data = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string; code?: string } & T) | null;
  if (data?.ok) return data;
  const code = data?.code ?? null;
  // `reload` first (MESITA-4264): the server changed under this page, which
  // is never "this QR is not valid", whatever the status says.
  if (code === "reload") throw new VisitError(RELOAD_WORDS, code, false);
  // 404 gone and 400 (not a token) both mean this QR is no proof.
  const invalid = code === "gone" || res.status === 400 || res.status === 404;
  throw new VisitError(
    invalid ? words.invalid : words.failed,
    code,
    invalid,
  );
}

export function getProof(token: string): Promise<Proof> {
  return call<Proof>("service-proof-get", { token });
}

export function markProofSeen(token: string): Promise<{ seen_at: string; already?: boolean }> {
  return call<{ seen_at: string; already?: boolean }>("service-proof-seen-mark", { token });
}

/** One Edge Function call, for this file and bill-api.ts. */
/** `keepalive` (MESITA-5940) lets a call made as the page leaves the screen
 *  outlive it. */
export async function post(name: string, body: Record<string, unknown>, opts: { keepalive?: boolean } = {}): Promise<{ res: Response | null; data: Record<string, unknown> | null }> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      keepalive: opts.keepalive === true,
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
