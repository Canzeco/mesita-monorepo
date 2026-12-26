// Input normalisation helpers shared by Edge Functions that accept
// user-typed strings (profile names, phones, free-form notes, etc.).

/** A string trimmed, or null when it is not a string or trims to nothing. */
export function nonBlank(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s : null;
}

/** The canonical 8-4-4-4-12 hex UUID shape, any case, the whole string. The
 *  one copy: every door and helper that checks an id tests this. */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A canonical 8-4-4-4-12 hex UUID string (any case). No trim: a caller
 *  that takes padded ids trims first. */
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** The lenient email shape: something@something.something, no spaces, the
 *  whole string. The one copy: each caller adds its own trim, case and
 *  length cap. No g or y flag, so it keeps no state between callers. */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An email trimmed and lowercased, or null when it is not a string or does
 *  not have the lenient email shape. No length cap. */
export function readEmail(v: unknown): string | null {
  const email = (nonBlank(v) ?? "").toLowerCase();
  return EMAIL_RE.test(email) ? email : null;
}

/** A string trimmed, or "" when it is not a string. */
export function trimmedText(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** A string trimmed and capped at maxLen, or null when it is not a string or
 *  trims to nothing. A non-string is null, never String()-ed. */
export function optString(v: unknown, maxLen: number): string | null {
  const s = nonBlank(v);
  return s === null ? null : s.slice(0, maxLen);
}

/** A finite number as-is, or null (no coercion: "3" is null). */
export function finiteOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Whole positive cents, from a number or a numeric string; else null. */
export function positiveCents(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
}
