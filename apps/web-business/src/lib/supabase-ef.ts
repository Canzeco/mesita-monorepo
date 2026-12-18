import { word } from "@/i18n/word";
import { createServerSupabase } from "@/lib/supabase/server";

// Server-side helper for calling the business app's `business-*` Edge
// Functions. Auth is the signed-in user's Supabase session (Google OAuth);
// supabase-js attaches the JWT. Each EF decides who may open a place
// (`_shared/business/place-access.ts`: a live place_members row, or a
// super admin) and refuses any non-Google session (`google_only`).
//
// Error handling is Result-style (never throws): callers branch on `.ok`.
// The guest web (web-landing) throws a typed `EFError` ({ code, status, fn, body });
// this app returns the same machine-readable fields on its failure object,
// so call sites can branch on a `code` (e.g. "place_already_exists")
// without re-parsing `.data` — see EFFailure below.
//
// When the EF sends no `error` sentence of its own, the owner reads
// UNREACHABLE and the function name, status and raw message go to the
// server log only.

/** What the owner reads when the EF gave no sentence of its own. */
const unreachable = () => word("errors.label.unreachable");

function logFailure(fnName: string, status: number, detail: unknown) {
  console.error(`[efInvoke] ${fnName} failed`, { status, detail });
}

/** Machine-readable failure, mirroring EFError's { code, status, fn, body }. */
type EFFailure = {
  ok: false;
  /** HTTP status from the EF response; 0 with no response or no ok body;
   *  500 when the Supabase client could not be made. */
  status: number;
  /** EF's machine-readable error code (body.code), or null if absent. */
  code: string | null;
  /** The invoked edge-function name. */
  fn: string;
  /** Human-readable message (EF body.error, else unreachable()). */
  error: string;
  /** The parsed error body (EFError's `body`), or null. */
  data: unknown;
};

type InvokeResult<T> = { ok: true; status: number; data: T } | EFFailure;

/** `obj.error` coerced to a string, or null when the field is absent. */
function readErrorField(obj: unknown): string | null {
  if (!obj || typeof obj !== "object" || !("error" in obj)) return null;
  return String((obj as { error: unknown }).error);
}

/** `obj.code`, kept only when it's actually a string. */
function readCodeField(obj: unknown): string | null {
  if (!obj || typeof obj !== "object" || !("code" in obj)) return null;
  const value = (obj as { code: unknown }).code;
  return typeof value === "string" ? value : null;
}

export async function efInvoke<T>(
  fnName: string,
  body: unknown,
): Promise<InvokeResult<T>> {
  let supabase: Awaited<ReturnType<typeof createServerSupabase>>;
  try {
    supabase = await createServerSupabase();
  } catch (err) {
    logFailure(fnName, 500, err instanceof Error ? err.message : "Supabase client init failed");
    return { ok: false, status: 500, code: null, fn: fnName, error: unreachable(), data: null };
  }

  const { data: parsed, error } = await supabase.functions.invoke<unknown>(
    fnName,
    // FormData rides as multipart (Profile's photo upload, MESITA-3504).
    { body: body instanceof FormData ? body : (body as Record<string, unknown>) },
  );

  if (error) {
    // FunctionsHttpError stashes the original Response on .context. Peel
    // off the EF's `{ ok: false, error, code }` body for a useful message.
    const ctx = (error as { context?: Response }).context;
    let inner: unknown = null;
    if (ctx && typeof ctx.clone === "function") {
      inner = await ctx
        .clone()
        .json()
        .catch(() => null);
      if (!inner) {
        const text = await ctx
          .clone()
          .text()
          .catch(() => "");
        if (text) inner = { error: text.slice(0, 500) };
      }
    }
    const innerError = readErrorField(inner);
    const code = readCodeField(inner);
    const status =
      ctx && typeof ctx.status === "number" ? ctx.status : 0;
    if (innerError === null) logFailure(fnName, status, error.message);
    return { ok: false, status, code, fn: fnName, error: innerError ?? unreachable(), data: inner };
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    (parsed as { ok?: unknown }).ok !== true
  ) {
    const own = readErrorField(parsed);
    if (own === null) logFailure(fnName, 0, "no ok body");
    const errMsg = own ?? unreachable();
    const code = readCodeField(parsed);
    return { ok: false, status: 0, code, fn: fnName, error: errMsg, data: parsed };
  }

  return { ok: true, status: 200, data: parsed as T };
}
