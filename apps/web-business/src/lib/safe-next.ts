// A `next` path is only ever this app's own path: one leading slash, no
// scheme, no protocol-relative `//host`. Anything else is dropped.
//
// Browsers strip tab, newline and carriage return from a URL and read a
// backslash as a slash, so `/\t/evil.com` or `/\\evil.com` would land on
// `//evil.com`. Any control character, DEL or backslash anywhere refuses the
// value, and the parsed URL must still be on this app's own origin.
const SENTINEL_ORIGIN = "https://next.invalid";

function hasUnsafeChar(raw: string): boolean {
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

export function safeNextPath(input: string | null | undefined): string | null {
  if (!input || typeof input !== "string") return null;
  // Judge the exact value that is returned: cut first, then check.
  const raw = input.slice(0, 300);
  if (hasUnsafeChar(raw)) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  let url: URL;
  try {
    url = new URL(raw, SENTINEL_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== SENTINEL_ORIGIN) return null;
  if (raw.startsWith("/auth/") || url.pathname.startsWith("/auth/")) return null;
  return raw.slice(0, 300);
}

export const NEXT_COOKIE = "mb_next";
