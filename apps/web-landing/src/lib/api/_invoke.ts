// The guest web's ONE Edge Function caller (imported from the old guest web's
// src/lib/api/_invoke.ts, MESITA-6434). Every read goes through invokeEF, and
// invokeEF asks the anonymous gate first: the visitor is always anonymous and
// holds no session, so an open read goes out, a quiet one is answered without
// a call, and an action opens the download page instead of a sign-in card.
// It reports the function's own error, never supabase-js's generic
// "non-2xx status code" text.

import type { SupabaseClient } from "@supabase/supabase-js";

import { anonymousGate, openApp } from "@/lib/anonymous";

// EVERY FUNCTION RUNS NEXT TO THE DATABASE (MESITA-3021): the project lives in
// us-west-2 (Oregon). The query parameter, not the `x-region` header, because
// the functions' CORS allow-list does not name that header.
const FUNCTION_REGION = "us-west-2";

type EFResult<T> =
  ({ ok: true } & T) | { ok: false; error: string; code?: string | null };

/** Thrown for every failure: a non-2xx answer, `ok: false`, or a gated call. */
export class EFError extends Error {
  readonly code: string | null;
  readonly status: number | null;
  readonly fn: string;
  readonly body: Record<string, unknown> | null;

  constructor(
    message: string,
    opts: {
      fn: string;
      code?: string | null;
      status?: number | null;
      body?: Record<string, unknown> | null;
    },
  ) {
    super(message);
    this.name = "EFError";
    this.code = opts.code ?? null;
    this.status = opts.status ?? null;
    this.fn = opts.fn;
    this.body = opts.body ?? null;
  }
}

export async function invokeEF<T>(
  client: SupabaseClient,
  fn: string,
  body: Record<string, unknown>,
  fallback = `${fn} failed`,
  query?: Record<string, string>,
): Promise<T> {
  // No session is ever held here (held = false).
  const gate = anonymousGate("anonymous", fn, body, false);
  if (gate.kind === "quiet") {
    if (gate.answer) return gate.answer as T;
    throw new EFError("Opens in the Mesita app", {
      fn,
      code: "anonymous",
      status: 401,
    });
  }
  if (gate.kind === "sign") {
    openApp();
    throw new EFError("Opens in the Mesita app", {
      fn,
      code: "app",
      status: 401,
    });
  }

  return callEF<T>(client, fn, body, fallback, query);
}

/** Add a place's calls (MESITA-6612): its two anonymous doors, and the
 *  place search (MESITA-6635), sent with the publishable key and no session,
 *  past the gate. The gate answers a visitor's consumer-places-suggest with
 *  an empty list (the phone's signed-out Search), so Add a place and
 *  Discover's bar (MESITA-7298) skip it; the server serves anonymous callers
 *  with a per-caller limit. A place's Upgrade page buys Premier the same way,
 *  through its own two anonymous doors (MESITA-6904).
 *  `ef-caller-acl.test.ts` names the five. */
export function invokeAddEF<T>(
  client: SupabaseClient,
  fn:
    | "consumer-places-suggest"
    | "consumer-place-create-anonymous-get"
    | "consumer-place-create-anonymous-start"
    | "consumer-premier-anonymous-get"
    | "consumer-premier-anonymous-start",
  body: Record<string, unknown>,
  fallback = `${fn} failed`,
): Promise<T> {
  return callEF<T>(client, fn, body, fallback);
}

/** The Contact form's send (MESITA-7445): the publishable key, no session,
 *  past the gate. `ef-caller-acl.test.ts` names it. */
export function invokeOpenEF<T>(
  client: SupabaseClient,
  fn: "consumer-contact-send",
  body: Record<string, unknown>,
  fallback = `${fn} failed`,
): Promise<T> {
  return callEF<T>(client, fn, body, fallback);
}

async function callEF<T>(
  client: SupabaseClient,
  fn: string,
  body: Record<string, unknown>,
  fallback: string,
  query?: Record<string, string>,
): Promise<T> {
  const { data, error } = await client.functions.invoke<EFResult<T>>(
    `${fn}?${new URLSearchParams({ ...query, forceFunctionRegion: FUNCTION_REGION }).toString()}`,
    { body },
  );

  if (error) {
    const parsed = await parseInvokeErrorBody(error);
    const message = pickErrorMessage(parsed) ?? fallback;
    const code = parsed && typeof parsed.code === "string" ? parsed.code : null;
    throw new EFError(message, {
      fn,
      code,
      status: readInvokeStatus(error),
      body: parsed,
    });
  }
  if (!data) throw new EFError(fallback, { fn });
  if (!data.ok) {
    throw new EFError(data.error ?? fallback, {
      fn,
      code: data.code ?? null,
      body: data as Record<string, unknown>,
    });
  }
  const rest: Record<string, unknown> = { ...data };
  delete rest.ok;
  return rest as T;
}

// supabase-js wraps a non-2xx answer in a FunctionsHttpError whose `.context`
// IS the Response. Peel the function's own body off it (JSON first, short
// plain text second).
async function parseInvokeErrorBody(
  error: unknown,
): Promise<Record<string, unknown> | null> {
  try {
    const res = (error as { context?: Response }).context;
    if (!res || typeof res.clone !== "function") return null;
    const json = await res
      .clone()
      .json()
      .catch(() => null);
    if (json && typeof json === "object")
      return json as Record<string, unknown>;
    const text = await res
      .clone()
      .text()
      .catch(() => null);
    if (text && text.length > 0 && text.length < 500) return { error: text };
    return null;
  } catch {
    return null;
  }
}

function pickErrorMessage(body: Record<string, unknown> | null): string | null {
  const msg = body?.error;
  return typeof msg === "string" && msg.length > 0 ? msg : null;
}

function readInvokeStatus(error: unknown): number | null {
  const res = (error as { context?: Response }).context;
  return res && typeof res.status === "number" ? res.status : null;
}
