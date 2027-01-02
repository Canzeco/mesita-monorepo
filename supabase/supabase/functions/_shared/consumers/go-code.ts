// The sign-in code Mesita Go asks for (consumer-go-code-send, MESITA-8275).

import { goCall } from "../core/go-server.ts";
import { json } from "../core/http.ts";
import { edgeAddress, limitHashKey, limitSubjectHash, limitTake } from "../core/limits.ts";
import type { OpenRequest } from "../core/request.ts";
import { goReservationsRefusal } from "../reservations/go-door.ts";
import { signInPhone } from "./sign-in-code.ts";

const AUTH_TIMEOUT_MS = 12_000;

export async function sendGoCode({ env, admin }: OpenRequest, req: Request, rawPhone: unknown): Promise<Response> {
  const refused = await goReservationsRefusal(admin, goCall(req.headers));
  if (refused) return refused;
  const phone = signInPhone(rawPhone);
  if (!phone) return json({ ok: false, code: "phone_invalid", error: "Enter the whole number with its country code." }, 400);
  const address = edgeAddress(req.headers);
  if (!address) return json({ ok: false, code: "address_unknown", error: "Couldn't send the code. Try again." }, 400);

  // Every text costs money: a count that can't be read sends nothing.
  const take = await limitTake(admin, "go_codes_per_address_hour", await limitSubjectHash(limitHashKey(), `go-code:${address}`));
  if (take.status === "refused") {
    return json({ ok: false, code: "go_limit", error: "Too many codes from here. Try again later.", retry_at: take.retryAt }, 429);
  }
  if (take.status === "failed") {
    console.error("[consumer-go-code-send] limit_take_failed", take.error);
    return json({ ok: false, error: "Couldn't send the code. Try again." }, 500);
  }

  let sent: Response;
  try {
    sent = await fetch(`${env.url}/auth/v1/otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: env.anonKey },
      body: JSON.stringify({ phone, create_user: true, channel: "sms" }),
      signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
    });
  } catch (err) {
    console.error("[consumer-go-code-send] auth_unreachable", err instanceof Error ? err.name : "unknown");
    return json({ ok: false, error: "Couldn't send the code. Try again." }, 502);
  }
  if (sent.ok) {
    await sent.body?.cancel();
    return json({ ok: true });
  }
  const said = (await sent.json().catch(() => null)) as { error_code?: unknown; msg?: unknown } | null;
  const code = typeof said?.error_code === "string" ? said.error_code : null;
  console.warn("[consumer-go-code-send] auth_refused", JSON.stringify({ status: sent.status, code }));
  return json({ ok: false, code, error: typeof said?.msg === "string" ? said.msg : "Couldn't send the code. Try again." }, sent.status);
}
