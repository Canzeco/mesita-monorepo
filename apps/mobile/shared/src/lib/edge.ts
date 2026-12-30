import { fetch } from "expo/fetch";
import { Platform } from "react-native";
import { z } from "zod";

import { anonymousGate } from "@/generated/shared/lib/anonymous-gate";
import { CAPABILITY_NAMES, type CapabilityName } from "@/generated/shared/capabilities";
import { CONTRACT } from "@/lib/build";
import { env } from "@/lib/env";
import { thisApp } from "@/lib/other-app";
import i18n from "@/lib/i18n/config";
import { forcedFetch } from "@/lib/pair-state";
import { report } from "@/lib/report";
import { currentToken, refreshToken, type Token } from "@/lib/supabase";

// The one way to call the backend (docs/mobile-app/data.md).

// The Edition checks' refusals (MESITA-6908), said in the guest's language:
// every screen shows a refusal's message as it comes.
const EDITION_REFUSALS: Record<string, string> = {
  photo_refused: "app.error.photoRefused",
  photo_check_unavailable: "app.error.photoCheckUnavailable",
  text_refused: "app.error.textRefused",
  text_check_unavailable: "app.error.textCheckUnavailable",
};

// A product that is off (docs/admins/capabilities.md), said the same way. A
// bare not_available, with no capability, is another feature's own refusal.
const OFF_LINES: Record<CapabilityName, string> = {
  reservations: "app.error.reservationsOff",
  payments: "app.error.paymentsOff",
  card: "app.error.cardOff",
  premier: "app.error.premierOff",
  rewards: "app.error.rewardsOff",
};

// The real fetch, except in a build that can force a state from a link (pair-state.ts).
const post = forcedFetch(fetch);

type EdgeErrorKind = "refusal" | "network" | "unreadable" | "server";
/** safe: ask again. after-fix: the guest changes something first.
 *  reconcile-first: it may have happened, re-read before asking again.
 *  never: the app cannot get past it. */
type EdgeRetry = "safe" | "after-fix" | "reconcile-first" | "never";

export class EdgeError extends Error {
  readonly fn: string;
  readonly kind: EdgeErrorKind;
  readonly retry: EdgeRetry;
  /** The server's code, or the app's own: network, timeout,
   *  unreadable_answer, http_<status>. */
  readonly code: string;
  readonly status: number | null;
  /** A refusal's extra fields. */
  readonly body: Record<string, unknown>;
  /** Supabase's sb-request-id: ties a screen to a backend log line. */
  readonly requestId: string | null;

  constructor(init: Omit<EdgeError, "name" | "stack" | "cause" | "toString">) {
    super(init.message);
    this.name = "EdgeError";
    this.fn = init.fn;
    this.kind = init.kind;
    this.retry = init.retry;
    this.code = init.code;
    this.status = init.status;
    this.body = init.body;
    this.requestId = init.requestId;
  }
}

/** An Edge refusal's code, or null for any other error. */
export const refusalCode = (err: unknown): string | null => (err instanceof EdgeError ? err.code : null);

/** What the auth feature hears: the refusals that move the gate. */
export type Refusal =
  | { code: "update_app" }
  | { code: "session" }
  // A business-* door takes only an account with a Google or an email-code identity
  // (MESITA-3105); the Business side's door hears it (docs/mobile-app/business-side.md).
  | { code: "google_only" }
  // A product Mesita switched off (MESITA-7724): what is on is read again.
  | { code: "not_available"; capability: CapabilityName };
const listeners = new Set<(refusal: Refusal) => void>();

export function onRefusal(listener: (refusal: Refusal) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** An answer nothing reads: any object will do. */
export const anyAnswer = z.object({}).passthrough();

/** A list the server may extend: a value this build does not know reads as
 *  "unknown", never as a failure. */
export function oneOf<const T extends readonly [string, ...string[]]>(...values: T) {
  return z.enum([...values, "unknown"] as [...T, "unknown"]).catch("unknown" as never);
}

type CallOptions = {
  /** A mutation may have happened when its answer is lost. */
  mutation?: boolean;
  signal?: AbortSignal;
  /** Skip the anonymous gate: Create a place, which sells with no account
   *  (MESITA-6761, the web's invokeAddEF, MESITA-6612), and the app's own
   *  texts (MESITA-7423). */
  noAccount?: boolean;
  /** An answer a model writes (Memo): waits as long as a mutation does. */
  slow?: boolean;
};

const READ_MS = 15_000;
const MUTATION_MS = 30_000;
/** Over the server's own limit on an Ask turn (memo-openai-turn.ts, 25 s). */
const SLOW_MS = 30_000;

type Answer = { status: number; requestId: string | null; json: unknown };

async function send(name: string, body: unknown, token: Token, opts: CallOptions): Promise<Answer> {
  const fail = (code: "network" | "timeout", message: string) =>
    new EdgeError({
      fn: name,
      kind: "network",
      retry: opts.mutation ? "reconcile-first" : "safe",
      code,
      status: null,
      message,
      body: {},
      requestId: null,
    });

  const abort = new AbortController();
  let timedOut = false;
  const timer = setTimeout(
    () => {
      timedOut = true;
      abort.abort();
    },
    opts.mutation ? MUTATION_MS : opts.slow ? SLOW_MS : READ_MS,
  );
  const cancel = () => abort.abort();
  opts.signal?.addEventListener("abort", cancel);
  if (opts.signal?.aborted) abort.abort();
  try {
    const res = await post(`${env.supabaseUrl}/functions/v1/${name}?forceFunctionRegion=us-west-2`, {
      method: "POST",
      headers: {
        apikey: env.supabaseKey,
        Authorization: `Bearer ${token.kind === "member" ? token.token : env.supabaseKey}`,
        // A form sets its own multipart type and boundary (expo/fetch).
        ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        // A browser may only send the headers the functions' CORS answer names,
        // and these two are not among them (MESITA-8138); a call without them is
        // never refused for its version, and the web is always the newest build.
        // Each app has its own oldest contract the server still takes.
        ...(Platform.OS === "web" ? {} : { "x-mesita-contract": String(CONTRACT), "x-mesita-app": thisApp }),
      },
      body: body instanceof FormData ? body : JSON.stringify(body),
      signal: abort.signal,
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Not JSON: classified by its status below.
    }
    return { status: res.status, requestId: res.headers.get("sb-request-id"), json };
  } catch (err) {
    if (opts.signal?.aborted && !timedOut) throw err;
    throw timedOut
      ? fail("timeout", i18n.t("app.label.mesitaTookTooLongToAnswer"))
      : fail("network", i18n.t("app.label.noConnection"));
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", cancel);
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export async function callEdge<S extends z.ZodType>(
  name: `consumer-${string}`,
  body: Record<string, unknown>,
  schema: S,
  opts: CallOptions = {},
): Promise<z.infer<S>> {
  return call(name, body, schema, opts, !opts.noAccount);
}

/** The Business side's one way to call the backend (docs/mobile-app/business-side.md, MESITA-6338):
 *  callEdge's path for a `business-*` door. Business is members only, so
 *  the anonymous gate is never asked; a call without an account is the
 *  server's own 401. */
export async function callBusiness<S extends z.ZodType>(
  name: `business-${string}`,
  body: Record<string, unknown>,
  schema: S,
  opts: CallOptions = {},
): Promise<z.infer<S>> {
  return call(name, body, schema, opts, false);
}

/** The one `admin-*` door the Business side's Admin page calls (MESITA-6393;
 *  the web-business card calls it too, MESITA-5981). It opens only for
 *  Mesita staff; the phone's law names it, and no other admin door. */
type AdminDoor = "admin-place-reviews-reload";

/** callBusiness's path for the one named admin door. */
export async function callAdmin<S extends z.ZodType>(
  name: AdminDoor,
  body: Record<string, unknown>,
  schema: S,
  opts: CallOptions = {},
): Promise<z.infer<S>> {
  return call(name, body, schema, opts, false);
}

/** callBusiness for a door that takes multipart/form-data (a photo upload):
 *  the same path, a FormData body. Always a mutation. */
export async function callBusinessForm<S extends z.ZodType>(
  name: `business-${string}`,
  body: FormData,
  schema: S,
  opts: CallOptions = {},
): Promise<z.infer<S>> {
  return call(name, body, schema, { ...opts, mutation: true }, false);
}

async function call<S extends z.ZodType>(
  name: string,
  body: Record<string, unknown> | FormData,
  schema: S,
  opts: CallOptions,
  gated: boolean,
): Promise<z.infer<S>> {
  let token = await currentToken();
  // Nothing was sent, so nothing can have happened.
  const unreachable = () =>
    new EdgeError({
      fn: name,
      kind: "network",
      retry: "safe",
      code: "network",
      status: null,
      message: i18n.t("app.label.noConnection"),
      body: {},
      requestId: null,
    });
  if (token.kind === "unreachable") throw unreachable();

  // NO SESSION (MESITA-6842: the phone has no guest mode, so this is the
  // sign-in screen, or a call caught by a sign-out): the shared table
  // (generated from place-profile) says what may still leave. A quiet call
  // answers empty and an action is refused, both unsent, with the server's
  // own `sign_in`.
  if (gated && token.kind === "anonymous") {
    const gate = anonymousGate("anonymous", name, body instanceof FormData ? {} : body, false);
    const signIn = () =>
      new EdgeError({
        fn: name,
        kind: "refusal",
        retry: "after-fix",
        code: "sign_in",
        status: 401,
        message: i18n.t("app.label.signInToContinue"),
        body: {},
        requestId: null,
      });
    if (gate.kind === "quiet") {
      const parsed = gate.answer ? schema.safeParse({ ok: true, ...gate.answer }) : null;
      if (parsed?.success) return parsed.data;
      throw signIn();
    }
    if (gate.kind === "sign") throw signIn();
  }

  let answer = await send(name, body, token, opts);

  // A 401 is answered before any work, so a mutation may be sent again.
  if (answer.status === 401 && token.kind === "member") {
    token = await refreshToken();
    if (token.kind === "unreachable") throw unreachable();
    if (token.kind === "anonymous") {
      emit({ code: "session" });
    } else {
      answer = await send(name, body, token, opts);
      if (answer.status === 401 && isSessionCode(answer.json)) emit({ code: "session" });
    }
  }

  return read(name, answer, schema, opts);
}

function isSessionCode(json: unknown): boolean {
  return isObject(json) && json.ok === false && (json.code === "sign_in" || json.code === "session_invalid");
}

function emit(refusal: Refusal) {
  listeners.forEach((listen) => listen(refusal));
}

function read<S extends z.ZodType>(name: string, answer: Answer, schema: S, opts: CallOptions): z.infer<S> {
  const { status, requestId, json } = answer;
  const envelope = isObject(json) && typeof json.ok === "boolean" ? json : null;
  const lost: EdgeRetry = opts.mutation ? "reconcile-first" : "safe";
  const make = (
    kind: EdgeErrorKind,
    retry: EdgeRetry,
    code: string,
    message: string,
    extra: Record<string, unknown> = {},
  ) => new EdgeError({ fn: name, kind, retry, code, status, message, body: extra, requestId });

  if (status >= 500) {
    const sentence = typeof envelope?.error === "string" ? envelope.error : i18n.t("app.label.mesitaCouldNotAnswer");
    const code = typeof envelope?.code === "string" ? envelope.code : `http_${status}`;
    const error = make("server", lost, code, sentence);
    report(error);
    throw error;
  }

  if (!envelope || (status >= 400 && envelope.ok)) {
    if (status < 400) throw unreadable(make, lost, ["(answer)"]);
    // A gateway's own answer: nothing of ours ran.
    throw make("refusal", status === 429 ? "safe" : "after-fix", `http_${status}`, i18n.t("app.label.mesitaCouldNotAnswer"));
  }

  if (!envelope.ok) {
    const { ok: _ok, code: rawCode, error: rawError, ...extra } = envelope;
    const code = typeof rawCode === "string" ? rawCode : `http_${status}`;
    const off = code === "not_available" ? (CAPABILITY_NAMES.find((name) => name === extra.capability) ?? null) : null;
    const message = off
      ? i18n.t(OFF_LINES[off])
      : Object.hasOwn(EDITION_REFUSALS, code)
      ? i18n.t(EDITION_REFUSALS[code])
      : typeof rawError === "string"
      ? rawError
      : i18n.t("app.label.somethingWentWrong");
    if (code === "update_app") emit({ code });
    if (code === "google_only") emit({ code });
    if (off) emit({ code: "not_available", capability: off });
    const retry: EdgeRetry = code === "update_app" ? "never" : "after-fix";
    throw make("refusal", retry, code, message, extra);
  }

  const parsed = schema.safeParse(envelope);
  if (parsed.success) return parsed.data;
  throw unreadable(make, lost, [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "(answer)"))]);
}

/** Says which keys failed and never their values. */
function unreadable(
  make: (kind: EdgeErrorKind, retry: EdgeRetry, code: string, message: string, extra?: Record<string, unknown>) => EdgeError,
  retry: EdgeRetry,
  keys: string[],
): EdgeError {
  const error = make("unreadable", retry, "unreadable_answer", i18n.t("app.label.mesitasAnswerCouldNotBeRead"), { keys });
  report(error, { keys: keys.join(" ") });
  return error;
}
