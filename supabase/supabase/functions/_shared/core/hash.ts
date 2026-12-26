// The one SHA-256 of a text, as hex (MESITA-7911). Stored rows are keyed by
// its output (pay codes, tab tokens, staff devices, legacy gift keys, claim
// codes, guarantor links, signed terms), so it never changes: the text's
// UTF-8 bytes in, 64 lower-case hex characters out, no salt, no prefix and
// no truncation. A caller that wants a prefix puts it in the text.
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
