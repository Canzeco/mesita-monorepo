// _shared/integrations/email/email.ts — the one email sender (MESITA-6621).
//
// Resend's HTTP API through plain fetch (decision: Resend, MESITA-6621; the
// provider is one function, so a switch is one file). Dormant until both
// Edge Function secrets are set:
//
//   EMAIL_API_KEY   the provider's API key
//   EMAIL_FROM      the sender, e.g. "Mesita <hola@mesita.ai>"
//
// With either unset it sends nothing and answers `skipped`. It NEVER throws:
// a refused or failed send answers `failed` with the reason, so a caller can
// log it and go on. The key is a secret, never in the repo or app_config.

import { errorMessage } from "../../core/errors.ts";
import { EMAIL_RE } from "../../core/input.ts";

export const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;

export type Email = {
  to: string;
  subject: string;
  text: string;
  /** An HTML body beside `text`, for mail apps that show it (MESITA-6944). */
  html?: string;
  /** Same key, same email: the provider sends a repeat once (24 h window). */
  idempotencyKey?: string;
};

export type EmailResult =
  | { status: "sent"; id: string | null }
  | { status: "skipped"; reason: "no_key" | "no_recipient" }
  | { status: "failed"; error: string };

export type EmailDeps = {
  env?: (name: string) => string | undefined;
  fetchFn?: typeof fetch;
};

/** Whether both secrets are set, so an email can go out at all. A purchase
 *  whose link travels by email asks first (MESITA-8110). */
export function emailReady(env: (name: string) => string | undefined = (k) => Deno.env.get(k)): boolean {
  return Boolean(env("EMAIL_API_KEY")?.trim() && env("EMAIL_FROM")?.trim());
}

export async function sendEmail(email: Email, deps: EmailDeps = {}): Promise<EmailResult> {
  const env = deps.env ?? ((k: string) => Deno.env.get(k));
  const key = env("EMAIL_API_KEY")?.trim();
  const from = env("EMAIL_FROM")?.trim();
  if (!key || !from) return { status: "skipped", reason: "no_key" };
  if (!EMAIL_RE.test(email.to)) return { status: "skipped", reason: "no_recipient" };
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  if (email.idempotencyKey) headers["Idempotency-Key"] = email.idempotencyKey;
  try {
    const res = await (deps.fetchFn ?? fetch)(RESEND_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await res.json().catch(() => null) as { id?: unknown; message?: unknown } | null;
    if (!res.ok) {
      const msg = typeof body?.message === "string" ? body.message : "";
      return { status: "failed", error: `http ${res.status}${msg ? `: ${msg}` : ""}` };
    }
    return { status: "sent", id: typeof body?.id === "string" ? body.id : null };
  } catch (err) {
    return { status: "failed", error: errorMessage(err) };
  }
}
