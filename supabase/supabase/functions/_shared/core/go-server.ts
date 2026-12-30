// Mesita Go's server (go.mesita.ai, MESITA-8186). Its browser never calls an
// Edge Function: Go's own server does, so the edge sees Vercel's address, not
// the visitor's. Go sends the visitor's address in `x-go-visitor` and proves
// itself with `x-go-secret`; without that proof the address is ignored, or
// anyone could pick whose count a limit is.
//
// GO_SERVER_SECRETS holds one secret, or two separated by a comma while one
// replaces the other, so changing it never cuts Go off. Unset, nobody is Go.

import { timingSafeEqual } from "./timing-safe-equal.ts";

/** Shorter than this is a mistake, never a secret. */
const MIN_SECRET = 32;
const ADDRESS = /^[0-9a-fA-F:.]{3,45}$/;

/** `none`: not a call from Go. `refused`: it says so and can't prove it. */
export type GoCall = "none" | "refused" | "proven";

export function goCall(headers: Headers): GoCall {
  const sent = headers.get("x-go-secret")?.trim();
  if (!sent) return "none";
  const known = (Deno.env.get("GO_SERVER_SECRETS") ?? "").split(",").map((s) => s.trim()).filter((s) => s.length >= MIN_SECRET);
  // Every known secret is compared, so the time says nothing about which.
  const proven = known.map((s) => timingSafeEqual(sent, s)).some(Boolean);
  if (!proven) console.error("[go] secret_refused");
  return proven ? "proven" : "refused";
}

/** The visitor's address as Go sends it, for a proven call only. */
export function goVisitor(headers: Headers): string | null {
  const address = headers.get("x-go-visitor")?.trim() ?? "";
  return ADDRESS.test(address) ? address : null;
}
