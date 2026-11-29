// The calls this app makes, with plain fetch: no sign-in on service.mesita.ai,
// so supabase-js has no session to carry. The proof token in the URL is the
// key (MESITA-3304). A refusal's words are the server's. The two
// NEXT_PUBLIC_SUPABASE_ variables are public and the build bakes them in, so
// changing one in Vercel needs a new build, and only a commit under
// apps/web-visit makes one.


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
  return call<Proof>("visit-web-get-proof", { token });
}

export function markProofSeen(token: string): Promise<{ seen_at: string }> {
  return call<{ seen_at: string }>("visit-web-mark-proof-seen", { token });
}

/** One Edge Function call, for this file and bill-api.ts. */
export async function post(name: string, body: Record<string, unknown>): Promise<{ res: Response | null; data: Record<string, unknown> | null }> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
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
